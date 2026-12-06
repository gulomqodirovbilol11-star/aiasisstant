"""
Mobile API Server — Telegram Bot backendini mobil ilovaga (React Native / Expo) bog'lovchi ko'prik.

Ushbu server 'mobile/App.js' ilovasidan keladigan matnli va ovozli xabarlarni qabul qiladi
hamda mavjud 'ai_service.py' (Gemini 3.8 Flash) orqali transkripsiya va javob qaytaradi.

Ishga tushirish:
    python mobile_api.py
"""

import json
import logging
import asyncio
import os
import base64
import hmac
import tempfile
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from config import config
from ai_service import AIService
from database import Database

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-7s | %(name)s : %(message)s"
)
logger = logging.getLogger("MobileAPI")

# AI xizmatini yuklash (Gemini 3.8 Flash)
ai_service = AIService(
    api_key=config.GEMINI_API_KEY,
    model_name=config.GEMINI_MODEL,
    urgency_keywords=config.urgency_keywords_list
)
db = Database(config.DATABASE_PATH)


class MobileAPIHandler(BaseHTTPRequestHandler):
    MAX_REQUEST_BYTES = 8 * 1024 * 1024

    def _send_cors_headers(self):
        """Mobil ilova (CORS) uchun zarur sarlavhalar"""
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")

    def _send_json(self, status_code: int, payload: dict):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self._send_cors_headers()
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _is_authorized(self) -> bool:
        supplied = self.headers.get("Authorization", "")
        expected = "Bearer " + config.MOBILE_API_TOKEN
        return bool(config.MOBILE_API_TOKEN) and hmac.compare_digest(supplied, expected)

    def _read_json(self):
        content_length = int(self.headers.get("Content-Length", "0"))
        if content_length <= 0 or content_length > self.MAX_REQUEST_BYTES:
            raise ValueError("So'rov hajmi noto'g'ri yoki ruxsat etilgan chegaradan katta.")
        return json.loads(self.rfile.read(content_length).decode("utf-8"))

    async def _run_task(self, command: str) -> str:
        name, _, argument = command.partition(" ")
        name = name.lower()
        argument = argument.strip()

        if name == "/help":
            return (
                "Bajariladigan buyruqlar:\n"
                "/digest — oxirgi 24 soat xabarlari bo'yicha Gemini hisoboti\n"
                "/search <so'z> — saqlangan xabarlardan qidirish\n"
                "/status — agent va ma'lumotlar bazasi holati\n"
                "/deleted — yaqinda o'chirilgan xabarlar"
            )

        if name == "/status":
            stats = await db.get_stats()
            return (
                f"AI modeli: {config.GEMINI_MODEL}\n"
                f"Jami xabarlar: {stats['total_messages']}\n"
                f"O'chirilgan xabarlar: {stats['deleted_messages']}\n"
                f"Kuzatilgan kontaktlar: {stats['total_users']}\n"
                f"Kuzatilgan chatlar: {stats['total_chats']}\n"
                f"AI xizmati: {'ulangan' if ai_service.client else 'API kaliti sozlanmagan'}"
            )

        if name == "/digest":
            since = (datetime.now(timezone.utc) - timedelta(hours=24)).isoformat()
            messages = await db.get_messages_for_digest(since)
            return await ai_service.generate_daily_digest(messages)

        if name == "/search":
            if not argument:
                return "Qidiruv uchun so'z kiriting. Misol: /search uchrashuv"
            results = await db.search_messages(argument, limit=10)
            if not results:
                return "Mos xabar topilmadi."
            lines = []
            for item in results:
                sender = item.get("sender_username") or item.get("sender_name") or "Noma'lum"
                text = item.get("voice_transcript") or item.get("text") or ""
                lines.append(f"[{item.get('date', '')[:16]}] {sender}: {text[:300]}")
            return "\n".join(lines)

        if name == "/deleted":
            messages = await db.get_recent_deleted_messages(limit=10)
            if not messages:
                return "O'chirilgan xabarlar topilmadi."
            lines = []
            for item in messages:
                sender = item.get("sender_username") or item.get("sender_name") or "Noma'lum"
                text = item.get("voice_transcript") or item.get("text") or "[media]"
                date = item.get("deleted_at") or item.get("date", "")
                lines.append(f"[{date[:16]}] {sender}: {text[:300]}")
            return "\n".join(lines)

        return "Bu buyruq qo'llab-quvvatlanmaydi. Mavjud buyruqlar uchun /help yuboring."

    def do_OPTIONS(self):
        """Preflight OPTIONS so'rovlariga javob berish"""
        self.send_response(200)
        self._send_cors_headers()
        self.end_headers()

    def do_GET(self):
        """Health-check va server holati"""
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self._send_cors_headers()
        self.end_headers()
        response = {
            "status": "online",
            "service": "Telegram AI Assistant Mobile API",
            "model": config.GEMINI_MODEL,
            "voice_supported": True
        }
        self.wfile.write(json.dumps(response, ensure_ascii=False).encode("utf-8"))

    def do_POST(self):
        """Mobil ilovadan matn yoki ovozli xabarni qabul qilish"""
        if not self._is_authorized():
            self._send_json(401, {"error": "API token noto'g'ri yoki kiritilmagan."})
            return

        try:
            payload = self._read_json()
        except (ValueError, UnicodeDecodeError, json.JSONDecodeError) as e:
            self._send_json(400, {"error": f"So'rov JSON formati noto'g'ri: {e}"})
            return

        # 1. MATNLI XABARLAR: /api/chat
        if self.path == "/api/chat":
            try:
                if not isinstance(payload, dict):
                    raise ValueError("So'rov JSON obyekti bo'lishi kerak.")
                user_message = payload.get("message", "")
                if not isinstance(user_message, str):
                    raise ValueError("Xabar matn ko'rinishida bo'lishi kerak.")
                user_message = user_message.strip()
                history = payload.get("history", [])

                logger.info(f"Yangi matnli xabar: {user_message[:60]}...")

                if not user_message:
                    self._send_json(400, {"error": "Xabar matni bo'sh bo'lishi mumkin emas."})
                    return
                if len(user_message) > 4000:
                    self._send_json(400, {"error": "Xabar 4000 belgidan oshmasligi kerak."})
                    return

                context_list = []
                if isinstance(history, list):
                    for item in history[-8:]:
                        if isinstance(item, dict):
                            context_list.append({
                                "is_outgoing": item.get("role") == "assistant",
                                "text": str(item.get("content", ""))[:4000]
                            })

                if user_message.startswith("/"):
                    reply = asyncio.run(self._run_task(user_message))
                else:
                    reply = asyncio.run(
                        ai_service.generate_chat_reply(
                        user_name="Mobil Foydalanuvchi",
                        user_age=25,
                        message_text=user_message,
                        context=context_list,
                        etiquette_rules="Xushmuomala, do'stona va Telegram assistentidek lo'nda javob bering."
                    )
                    )

                self._send_json(200, {"reply": reply, "status": "success", "model": config.GEMINI_MODEL})

            except Exception as e:
                logger.error(f"Xabarni qayta ishlashda xato: {e}", exc_info=True)
                self._send_json(500, {"error": "Xabarni qayta ishlashda server xatosi.", "status": "error"})

        # 2. OVOZLI XABARLAR: /api/voice
        elif self.path == "/api/voice":
            tmp_path = None
            try:
                if not isinstance(payload, dict):
                    raise ValueError("So'rov JSON obyekti bo'lishi kerak.")
                audio_base64 = payload.get("audio_base64", "")
                audio_ext = payload.get("ext", "m4a")

                if not isinstance(audio_base64, str) or not audio_base64:
                    self._send_json(400, {"error": "Audio fayli topilmadi."})
                    return
                if audio_ext not in {"m4a", "mp3", "wav", "ogg", "opus"}:
                    self._send_json(400, {"error": "Audio fayl kengaytmasi qo'llab-quvvatlanmaydi."})
                    return
                try:
                    audio_data = base64.b64decode(audio_base64, validate=True)
                except ValueError:
                    self._send_json(400, {"error": "Audio ma'lumoti Base64 formatida noto'g'ri."})
                    return
                if not audio_data or len(audio_data) > 6 * 1024 * 1024:
                    self._send_json(400, {"error": "Audio bo'sh yoki ruxsat etilgan hajmdan katta."})
                    return

                # Vaqtinchalik audio fayl yaratish
                with tempfile.NamedTemporaryFile(suffix=f".{audio_ext}", delete=False) as tmp:
                    tmp_path = tmp.name
                    tmp.write(audio_data)

                logger.info(f"Ovozli xabar qabul qilindi, hajmi: {os.path.getsize(tmp_path)} bayt")

                # Gemini orqali ovozni matnga o'girish (transcription)
                transcript = asyncio.run(ai_service.transcribe_voice(tmp_path))
                logger.info(f"Transkripsiya natijasi: {transcript}")

                if not transcript:
                    transcript = "Ovozni aniqlab bo'lmadi"
                    reply = "Kechirasiz, ovozli xabaringizni aniq eshita olmadim. Qaytadan yozib yubora olasizmi?"
                else:
                    # Matn asosida AI javobini generatsiya qilish
                    reply = asyncio.run(
                        ai_service.generate_chat_reply(
                            user_name="Mobil Foydalanuvchi",
                            user_age=25,
                            message_text=transcript,
                            context=[],
                            etiquette_rules="Xushmuomala, do'stona va Telegram assistentidek lo'nda javob bering."
                        )
                    )

                result = {
                    "transcript": transcript,
                    "reply": reply,
                    "status": "success"
                }
                self._send_json(200, result)

            except Exception as e:
                logger.error(f"Ovozli xabarni qayta ishlashda xato: {e}", exc_info=True)
                self._send_json(500, {"error": "Ovozli xabarni qayta ishlashda server xatosi.", "status": "error"})
            finally:
                if tmp_path and os.path.exists(tmp_path):
                    os.remove(tmp_path)

        else:
            self._send_json(404, {"error": "API manzili topilmadi."})


def run_server(port: int = config.MOBILE_PORT):
    if len(config.MOBILE_API_TOKEN) < 32 or config.MOBILE_API_TOKEN.startswith("change_"):
        raise RuntimeError(
            "MOBILE_API_TOKEN uchun kamida 32 belgili tasodifiy tokenni .env fayliga kiriting."
        )

    config.ensure_directories()
    asyncio.run(db.init_db())
    server_address = ("0.0.0.0", port)
    httpd = ThreadingHTTPServer(server_address, MobileAPIHandler)
    logger.info(f"🚀 Mobil API Server http://0.0.0.0:{port} da ishga tushdi!")
    logger.info(f"📱 Telefoningizdan ulanish uchun: http://<KOMPYUTER_IP>:{port}/api/chat")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        logger.info("Server to'xtatildi.")
        httpd.server_close()


if __name__ == "__main__":
    port = int(os.environ.get("MOBILE_PORT", config.MOBILE_PORT))
    run_server(port)
