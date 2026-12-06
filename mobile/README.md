# 📱 AI Yordamchi — React Native & Expo Mobil Ilovasi

Ushbu loyiha Telegram botdagi shaxsiy AI yordamchingizni zamonaviy mobil ilovaga (iOS va Android) aylantirish uchun tayyorlangan.

---

## 🚀 1. Telefoningizda (Expo Go) ishga tushirish

### 1-qadam: Expo Go ilovasini yuklab oling
- **Android**: Google Play Store'dan `Expo Go` ni o'rnating.
- **iPhone / iPad**: App Store'dan `Expo Go` ni o'rnating.

### 2-qadam: Bog'liqliklarni o'rnatish
Terminalda `mobile` papkasiga o'ting va paketlarni o'rnating:
```bash
cd mobile
npm install
```

### 3-qadam: Ilovani ishga tushirish
```bash
npx expo start
```
Terminalda **QR kod** paydo bo'ladi:
- **Android**: Expo Go ilovasini ochib, QR kodni skanerlang.
- **iPhone**: Kamera ilovasi bilan QR kodni skanerlab, "Open in Expo Go" tugmasini bosing.

Ilova backendga ulanadi; ulangan API va Gemini javobi bo'lmasa, xatoni chatda ko'rsatadi.

---

## 🔗 2. Haqiqiy Telegram Bot Backendiga ulash

Mavjud Python loyihangizdagi `ai_service.py` (Gemini AI) ni mobil ilovaga ulash uchun quyidagilarni bajaring:

### 1-qadam: API token va modelni sozlang
Loyiha asosiy papkasidagi `.env` faylida:
```bash
GEMINI_API_KEY=Google_AI_Studio_kalitingiz
GEMINI_MODEL=gemini-3.8-flash
MOBILE_API_TOKEN=uzun_va_tasodifiy_maxfiy_token
```
Token yaratish uchun:
```powershell
python -c "import secrets; print(secrets.token_urlsafe(32))"
```

### 2-qadam: Telegram agent va mobil API serverini ishga tushiring
Loyiha asosiy papkasida (`My AI Agent`):
```powershell
.\venv\Scripts\python.exe main.py
```
Telegram xabarlari bazaga yozilishi va agent vazifalari to'liq ishlashi uchun bu jarayon ishlayotgan bo'lishi kerak. Boshqa terminalda mobil API'ni ishga tushiring:
```powershell
.\venv\Scripts\python.exe mobile_api.py
```
API odatda `http://0.0.0.0:8090` manzilida ishlaydi. `main.py` dagi health-check server `8080`, Expo Metro bundler esa `8081` portidan foydalanadi; shu sabab mobil API alohida `8090` portiga biriktirilgan.
HTTP ulanishini faqat o'zingiz ishonadigan mahalliy tarmoqda ishlating; internetga joylashtirishda HTTPS ishlatadigan gateway/proxy ortiga joylashtiring.

### 3-qadam: Kompyuteringizning mahalliy Wi-Fi IP manzilini bilib oling
Windows PowerShell terminalida:
```powershell
ipconfig
```
`IPv4 Address` qatoridagi manzilni oling (masalan: `192.168.1.15`). Telefon va kompyuter bir Wi-Fi tarmog'ida bo'lishi kerak.

### 4-qadam: Mobil API manzilini sozlang
`mobile/.env` faylini yarating va kompyuteringiz IP manzilini kiriting:
```env
EXPO_PUBLIC_API_BASE_URL=http://192.168.1.15:8090
```

Expo serverini qayta ishga tushiring, ilovadagi ⚙️ sozlamalarga `.env` dagi `MOBILE_API_TOKEN` ni kiriting. Matnli chat Gemini 3.8 Flash'ga ulanadi. `/digest`, `/search <so'z>`, `/status`, `/deleted` va `/help` buyruqlari agent bazasidagi haqiqiy ma'lumotlardan foydalanadi.

Google API kaliti va tokenni hech qachon mobil ilova kodi yoki repoga joylamang. API uchun faqat o'zingiz ishongan tarmoqdan foydalaning.
