import React, { useState, useRef, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  StatusBar,
  ActivityIndicator,
  Animated,
  Alert,
  Modal,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

// ============================================================================
// ⚙️ 1. SOZLAMALAR VA BACKEND API SHABLONI
// ============================================================================
const CONFIG = {
  BOT_NAME: 'AI Yordamchi',
  BOT_STATUS_ONLINE: 'onlayn',
  BOT_STATUS_TYPING: 'yozmoqda...',
  BOT_STATUS_LISTENING: 'ovozni tinglamoqda...',
};
const API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL ||
  (Platform.OS === 'web' ? 'http://localhost:8090' : 'http://192.168.1.100:8090');
const createAuthorizationHeaders = (token) => {
  if (!token.trim()) {
    throw new Error("Backend sozlamalariga MOBILE_API_TOKEN kiriting.");
  }
  return {
    'Content-Type': 'application/json',
    Authorization: ['Bearer', token.trim()].join(' '),
  };
};

// ============================================================================
// 🚀 3. BACKEND API SO'ROV SHABLONLARI
// ============================================================================
const sendTextMessageToBackend = async (userMessage, chatHistory, apiToken) => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 20000);

  try {
    const response = await fetch(`${API_BASE_URL.replace(/\/+$/, '')}/api/chat`, {
      method: 'POST',
      headers: createAuthorizationHeaders(apiToken),
      signal: controller.signal,
      body: JSON.stringify({
        message: userMessage,
        history: chatHistory.map((m) => ({
          role: m.sender === 'user' ? 'user' : 'assistant',
          content: m.text,
        })),
      }),
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || `Server xatosi: ${response.status}`);
    }

    const data = await response.json();
    if (typeof data.reply !== 'string') {
      throw new Error("Server javobida AI xabari topilmadi.");
    }
    return data.reply;
  } catch (error) {
    clearTimeout(timeoutId);
    if (error.name === 'AbortError') {
      throw new Error("Serverdan javob kutish vaqti tugadi (Timeout).");
    }
    throw new Error(`Backend bilan bog'lanib bo'lmadi (${error.message}).`);
  }
};

const sendVoiceMessageToBackend = async (durationSec, apiToken) => {
  try {
    const res = await fetch(`${API_BASE_URL.replace(/\/+$/, '')}/api/voice`, {
      method: 'POST',
      headers: createAuthorizationHeaders(apiToken),
      body: JSON.stringify({
        duration: durationSec,
        type: 'voice',
      }),
    });

    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      throw new Error(errorData.error || `Ovoz xatoligi: ${res.status}`);
    }

    const data = await res.json();
    if (typeof data.reply !== 'string') {
      throw new Error("Server javobida AI xabari topilmadi.");
    }
    return data.reply;
  } catch (error) {
    throw new Error(`Backend bilan bog'lanib bo'lmadi (${error.message}).`);
  }
};

// ============================================================================
// 📱 4. ASOSIY ILOVA KOMPONENTI (App)
// ============================================================================
export default function App() {
  const [messages, setMessages] = useState([
    {
      id: 'init-1',
      text: "Assalomu alaykum! Men Gemini 3.8 Flash'ga ulangan AI yordamchingizman. Oddiy savol bering yoki /help buyrug'ini yuboring.",
      sender: 'assistant',
      timestamp: formatTime(new Date()),
      status: 'read',
    },
  ]);

  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [statusText, setStatusText] = useState(CONFIG.BOT_STATUS_ONLINE);
  const [apiToken, setApiToken] = useState('');
  const [draftApiToken, setDraftApiToken] = useState('');
  const [settingsVisible, setSettingsVisible] = useState(false);

  // Ovoz yozish holatlari (Expo Go bilan 100% mos)
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const recordingIntervalRef = useRef(null);

  const flatListRef = useRef(null);
  const dotAnimation = useRef(new Animated.Value(0)).current;

  // Typing animatsiyasi
  useEffect(() => {
    if (isLoading) {
      Animated.loop(
        Animated.sequence([
          Animated.timing(dotAnimation, {
            toValue: 1,
            duration: 500,
            useNativeDriver: true,
          }),
          Animated.timing(dotAnimation, {
            toValue: 0,
            duration: 500,
            useNativeDriver: true,
          }),
        ])
      ).start();
    } else {
      dotAnimation.setValue(0);
    }
  }, [isLoading]);

  // Xabarlar o'zgarganda pastga scroll qilish
  useEffect(() => {
    const timer = setTimeout(() => {
      flatListRef.current?.scrollToEnd({ animated: true });
    }, 120);
    return () => clearTimeout(timer);
  }, [messages, isLoading, isRecording]);

  function formatTime(date) {
    const hours = date.getHours().toString().padStart(2, '0');
    const minutes = date.getMinutes().toString().padStart(2, '0');
    return `${hours}:${minutes}`;
  }

  function formatDuration(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }

  // Matnli xabar yuborish
  const handleSendText = async (overrideText = null) => {
    const textToSend = (overrideText || inputText).trim();
    if (!textToSend || isLoading) return;

    const userMessageId = Date.now().toString();
    const newUserMessage = {
      id: userMessageId,
      text: textToSend,
      sender: 'user',
      timestamp: formatTime(new Date()),
      status: 'delivered',
    };

    const updatedMessages = [...messages, newUserMessage];
    setMessages(updatedMessages);
    setInputText('');
    setIsLoading(true);
    setStatusText(CONFIG.BOT_STATUS_TYPING);

    try {
      const replyText = await sendTextMessageToBackend(textToSend, messages, apiToken);
      const assistantMessage = {
        id: (Date.now() + 1).toString(),
        text: replyText,
        sender: 'assistant',
        timestamp: formatTime(new Date()),
      };
      setMessages((prev) => [...prev, assistantMessage]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: (Date.now() + 1).toString(),
          text: `⚠️ Xatolik: ${err.message}`,
          sender: 'assistant',
          isError: true,
          timestamp: formatTime(new Date()),
        },
      ]);
    } finally {
      setIsLoading(false);
      setStatusText(CONFIG.BOT_STATUS_ONLINE);
    }
  };

  // ==========================================
  // 🎙️ OVOZLI XABAR BOSHQARUVI
  // ==========================================
  const handleStartRecording = () => {
    Alert.alert('Ovozli xabar', "Ovoz yozish hali mobil ilovada ulanmagan. Hozircha matn yuboring.");
  };

  const handleCancelRecording = () => {
    if (recordingIntervalRef.current) clearInterval(recordingIntervalRef.current);
    setIsRecording(false);
    setRecordingSeconds(0);
  };

  const handleStopAndSendRecording = async () => {
    if (recordingIntervalRef.current) clearInterval(recordingIntervalRef.current);
    const duration = recordingSeconds || 1;
    setIsRecording(false);
    setRecordingSeconds(0);

    const voiceMessageId = Date.now().toString();
    const newVoiceMessage = {
      id: voiceMessageId,
      text: `🎤 Ovozli xabar (${formatDuration(duration)})`,
      isVoice: true,
      duration: duration,
      sender: 'user',
      timestamp: formatTime(new Date()),
      status: 'delivered',
    };

    setMessages((prev) => [...prev, newVoiceMessage]);
    setIsLoading(true);
    setStatusText(CONFIG.BOT_STATUS_LISTENING);

    try {
      const replyText = await sendVoiceMessageToBackend(duration, apiToken);
      const assistantMessage = {
        id: (Date.now() + 1).toString(),
        text: replyText,
        sender: 'assistant',
        timestamp: formatTime(new Date()),
      };
      setMessages((prev) => [...prev, assistantMessage]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: (Date.now() + 1).toString(),
          text: "Ovozli xabarni qayta ishlashda xatolik yuz berdi.",
          sender: 'assistant',
          isError: true,
          timestamp: formatTime(new Date()),
        },
      ]);
    } finally {
      setIsLoading(false);
      setStatusText(CONFIG.BOT_STATUS_ONLINE);
    }
  };

  // Chatni tozalash
  const handleClearChat = () => {
    Alert.alert(
      'Chatni tozalash',
      'Haqiqatan ham barcha xabarlarni tozalashni xohlaysizmi?',
      [
        { text: 'Bekor qilish', style: 'cancel' },
        {
          text: 'Tozalash',
          style: 'destructive',
          onPress: () => {
            setMessages([
              {
                id: Date.now().toString(),
                text: "Chat tarixi tozalandi. Sizga qanday yordam berishim mumkin?",
                sender: 'assistant',
                timestamp: formatTime(new Date()),
              },
            ]);
          },
        },
      ]
    );
  };

  const quickSuggestions = [
    '/digest',
    '/status',
    '/search',
    '/help',
  ];

  const openSettings = () => {
    setDraftApiToken(apiToken);
    setSettingsVisible(true);
  };

  const saveSettings = () => {
    if (!draftApiToken.trim()) {
      Alert.alert('Token kiritilmagan', 'Serverdagi MOBILE_API_TOKEN qiymatini kiriting.');
      return;
    }
    setApiToken(draftApiToken.trim());
    setSettingsVisible(false);
  };

  // Xabar elementi
  const renderMessageItem = ({ item }) => {
    const isUser = item.sender === 'user';

    return (
      <View
        style={[
          styles.messageRow,
          isUser ? styles.messageRowUser : styles.messageRowAssistant,
        ]}
      >
        {!isUser && (
          <View style={styles.assistantAvatarSmall}>
            <Ionicons name="sparkles" size={14} color="#FFFFFF" />
          </View>
        )}

        <View
          style={[
            styles.messageBubble,
            isUser ? styles.userBubble : styles.assistantBubble,
            item.isError && styles.errorBubble,
          ]}
        >
          {item.isVoice ? (
            <View style={styles.voiceMessageContent}>
              <View style={styles.voicePlayButton}>
                <Ionicons name="play" size={16} color="#517DA2" />
              </View>
              <Text
                style={[
                  styles.messageText,
                  isUser ? styles.userMessageText : styles.assistantMessageText,
                  styles.voiceMessageText,
                ]}
              >
                {item.text}
              </Text>
            </View>
          ) : (
            <Text
              style={[
                styles.messageText,
                isUser ? styles.userMessageText : styles.assistantMessageText,
                item.isError && styles.errorMessageText,
              ]}
              selectable
            >
              {item.text}
            </Text>
          )}

          <View style={styles.messageMeta}>
            <Text
              style={[
                styles.messageTime,
                isUser ? styles.userMessageTime : styles.assistantMessageTime,
              ]}
            >
              {item.timestamp}
            </Text>
            {isUser && (
              <Ionicons
                name="checkmark-done"
                size={14}
                color="#4FAE4E"
                style={styles.checkmarkIcon}
              />
            )}
          </View>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.rootSafeArea}>
      <StatusBar barStyle="light-content" backgroundColor="#517DA2" translucent={false} />

      {/* 1. TELEGRAM HEADER */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={styles.avatarContainer}>
            <Ionicons name="bot" size={22} color="#FFFFFF" />
            <View style={styles.onlineBadge} />
          </View>
          <View style={styles.headerTitleContainer}>
            <Text style={styles.headerTitle}>{CONFIG.BOT_NAME}</Text>
            <Text style={styles.headerSubtitle}>{statusText}</Text>
          </View>
        </View>

        <View style={styles.headerActions}>
          <TouchableOpacity
            style={styles.headerButton}
            onPress={openSettings}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="settings-outline" size={20} color="#FFFFFF" />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.headerButton}
            onPress={handleClearChat}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="trash-outline" size={20} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </View>

      {/* 2. CHAT MAYDONI VA KLAVIATURA MOSLASHUVI */}
      <KeyboardAvoidingView
        style={styles.chatArea}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <FlatList
          ref={flatListRef}
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={renderMessageItem}
          contentContainerStyle={styles.messagesList}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={
            <View style={styles.dateBadgeContainer}>
              <View style={styles.dateBadge}>
                <Text style={styles.dateBadgeText}>Bugun</Text>
              </View>
            </View>
          }
          ListFooterComponent={
            isLoading ? (
              <View style={[styles.messageRow, styles.messageRowAssistant]}>
                <View style={styles.assistantAvatarSmall}>
                  <Ionicons name="sparkles" size={14} color="#FFFFFF" />
                </View>
                <View style={[styles.messageBubble, styles.assistantBubble, styles.typingBubble]}>
                  <Animated.View
                    style={[
                      styles.typingIndicator,
                      {
                        opacity: dotAnimation.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0.3, 1],
                        }),
                      },
                    ]}
                  >
                    <Ionicons name="ellipsis-horizontal" size={20} color="#6B7B8A" />
                    <Text style={styles.typingText}> {statusText}...</Text>
                  </Animated.View>
                </View>
              </View>
            ) : null
          }
        />

        {/* 3. TEZKOR SAVOLLAR / BUYRUQLAR (Telegram Reply Chips) */}
        {!isRecording && (
          <View style={styles.suggestionsContainer}>
            <FlatList
              horizontal
              showsHorizontalScrollIndicator={false}
              data={quickSuggestions}
              keyExtractor={(item, index) => index.toString()}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.suggestionChip}
                  onPress={() => handleSendText(item)}
                  disabled={isLoading}
                >
                  <Text style={styles.suggestionChipText}>{item}</Text>
                </TouchableOpacity>
              )}
              contentContainerStyle={styles.suggestionsList}
            />
          </View>
        )}

        {/* 4. MATN KIRITISH VA OVOZ YOZISH MAYDONI */}
        <View style={styles.inputContainer}>
          {isRecording ? (
            // OVOZ YOZISH HOLATI
            <View style={styles.recordingRow}>
              <View style={styles.recordingPulse}>
                <View style={styles.recordingDot} />
                <Text style={styles.recordingTimerText}>
                  {formatDuration(recordingSeconds)}
                </Text>
              </View>

              <TouchableOpacity style={styles.cancelRecordButton} onPress={handleCancelRecording}>
                <Text style={styles.cancelRecordText}>Bekor qilish</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.sendRecordButton} onPress={handleStopAndSendRecording}>
                <Ionicons name="arrow-up" size={22} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          ) : (
            // ODDIY MATN KIRITISH HOLATI
            <View style={styles.inputRow}>
              <TouchableOpacity
                style={styles.attachButton}
                onPress={() =>
                  Alert.alert('Fayl biriktirish', "Telegramdagi kabi rasm yoki hujjat yuborish imkoniyati.")
                }
              >
                <Ionicons name="attach-outline" size={26} color="#7E8B99" />
              </TouchableOpacity>

              <TextInput
                style={styles.textInput}
                value={inputText}
                onChangeText={setInputText}
                placeholder="Xabar yozing..."
                placeholderTextColor="#8E9DAA"
                multiline
                maxLength={1000}
                returnKeyType="send"
                onSubmitEditing={() => {
                  if (inputText.trim()) handleSendText();
                }}
              />

              {inputText.trim().length > 0 ? (
                <TouchableOpacity
                  style={[styles.actionButton, styles.sendButtonActive]}
                  onPress={() => handleSendText()}
                  disabled={isLoading}
                >
                  {isLoading ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Ionicons name="paper-plane" size={18} color="#FFFFFF" />
                  )}
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={[styles.actionButton, styles.micButton]}
                  onPress={handleStartRecording}
                  disabled={isLoading}
                >
                  <Ionicons name="mic" size={22} color="#FFFFFF" />
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
      <Modal
        visible={settingsVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setSettingsVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.settingsCard}>
            <Text style={styles.settingsTitle}>Backend sozlamalari</Text>
            <Text style={styles.settingsDescription}>
              Serverdagi MOBILE_API_TOKEN qiymatini kiriting. Token faqat ilova ochiq turganda xotirada saqlanadi.
            </Text>
            <TextInput
              style={styles.settingsInput}
              value={draftApiToken}
              onChangeText={setDraftApiToken}
              placeholder="MOBILE_API_TOKEN"
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
            />
            <View style={styles.settingsActions}>
              <TouchableOpacity onPress={() => setSettingsVisible(false)}>
                <Text style={styles.settingsCancel}>Bekor qilish</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.settingsSaveButton} onPress={saveSettings}>
                <Text style={styles.settingsSaveText}>Saqlash</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

// ============================================================================
// 🎨 YANGILANGAN TELEGRAM DIZAYN STILLARI
// ============================================================================
const styles = StyleSheet.create({
  rootSafeArea: {
    flex: 1,
    backgroundColor: '#517DA2',
  },
  chatArea: {
    flex: 1,
    backgroundColor: '#E6ECEF',
  },

  // Header
  header: {
    height: 56,
    backgroundColor: '#517DA2',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 2,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarContainer: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#6590B5',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  onlineBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#4CD964',
    borderWidth: 1.5,
    borderColor: '#517DA2',
  },
  headerTitleContainer: {
    justifyContent: 'center',
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: 'bold',
  },
  headerSubtitle: {
    color: '#DCE8F2',
    fontSize: 12,
    marginTop: 1,
  },
  headerButton: {
    padding: 6,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    padding: 24,
  },
  settingsCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 20,
  },
  settingsTitle: {
    color: '#1C1C1E',
    fontSize: 18,
    fontWeight: '700',
  },
  settingsDescription: {
    color: '#687784',
    fontSize: 13,
    lineHeight: 18,
    marginTop: 8,
    marginBottom: 14,
  },
  settingsInput: {
    backgroundColor: '#F3F5F7',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginTop: 8,
    color: '#1C1C1E',
  },
  settingsActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 20,
    marginTop: 20,
  },
  settingsCancel: {
    color: '#517DA2',
    fontWeight: '600',
  },
  settingsSaveButton: {
    backgroundColor: '#517DA2',
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  settingsSaveText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },

  // Xabarlar
  messagesList: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 16,
  },
  dateBadgeContainer: {
    alignItems: 'center',
    marginVertical: 8,
  },
  dateBadge: {
    backgroundColor: 'rgba(0, 0, 0, 0.18)',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  dateBadgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },

  messageRow: {
    flexDirection: 'row',
    marginVertical: 4,
    alignItems: 'flex-end',
  },
  messageRowUser: {
    justifyContent: 'flex-end',
  },
  messageRowAssistant: {
    justifyContent: 'flex-start',
  },
  assistantAvatarSmall: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#517DA2',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 6,
    marginBottom: 4,
  },

  messageBubble: {
    maxWidth: '80%',
    paddingHorizontal: 12,
    paddingVertical: 8,
    elevation: 1,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowOffset: { width: 0, height: 1 },
    shadowRadius: 1,
  },
  userBubble: {
    backgroundColor: '#EFFDDE',
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    borderBottomLeftRadius: 14,
    borderBottomRightRadius: 3,
    marginLeft: 36,
  },
  assistantBubble: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    borderBottomRightRadius: 14,
    borderBottomLeftRadius: 3,
    marginRight: 36,
  },
  errorBubble: {
    backgroundColor: '#FFEBEA',
    borderColor: '#FF3B30',
    borderWidth: 0.5,
  },
  typingBubble: {
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  typingIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  typingText: {
    fontSize: 12,
    color: '#6B7B8A',
    fontStyle: 'italic',
  },

  messageText: {
    fontSize: 15,
    lineHeight: 20,
  },
  userMessageText: {
    color: '#000000',
  },
  assistantMessageText: {
    color: '#1C1C1E',
  },
  errorMessageText: {
    color: '#D32F2F',
  },

  voiceMessageContent: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 2,
  },
  voicePlayButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#D9E8F5',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  voiceMessageText: {
    fontWeight: '600',
    color: '#345E85',
  },

  messageMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-end',
    marginTop: 4,
    marginLeft: 8,
  },
  messageTime: {
    fontSize: 10.5,
  },
  userMessageTime: {
    color: '#537C51',
  },
  assistantMessageTime: {
    color: '#8E9DAA',
  },
  checkmarkIcon: {
    marginLeft: 3,
  },

  // Takliflar (Chips)
  suggestionsContainer: {
    backgroundColor: '#E6ECEF',
    paddingVertical: 4,
  },
  suggestionsList: {
    paddingHorizontal: 10,
    gap: 8,
  },
  suggestionChip: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#D0D8DE',
  },
  suggestionChipText: {
    fontSize: 13,
    color: '#3A6D99',
    fontWeight: '500',
  },

  // Pastki matn kiritish paneli (Android tugmalari ustida joylashadi)
  inputContainer: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderColor: '#DFE5EA',
    paddingHorizontal: 8,
    paddingTop: 8,
    paddingBottom: Platform.OS === 'android' ? 26 : 14, // Telefon navigatsiyasidan yuqoriga ko'tarildi
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  attachButton: {
    padding: 8,
  },
  textInput: {
    flex: 1,
    minHeight: 40,
    maxHeight: 110,
    backgroundColor: '#F3F5F7',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 8,
    fontSize: 15,
    color: '#000000',
    marginHorizontal: 4,
  },
  actionButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sendButtonActive: {
    backgroundColor: '#517DA2',
  },
  micButton: {
    backgroundColor: '#517DA2',
  },

  // Ovoz yozish paneli
  recordingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    height: 44,
  },
  recordingPulse: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  recordingDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#FF3B30',
    marginRight: 8,
  },
  recordingTimerText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#FF3B30',
  },
  cancelRecordButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  cancelRecordText: {
    color: '#8E9DAA',
    fontSize: 14,
  },
  sendRecordButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#517DA2',
    justifyContent: 'center',
    alignItems: 'center',
  },
});
