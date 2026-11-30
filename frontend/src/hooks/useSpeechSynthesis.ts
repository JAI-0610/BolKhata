import { useCallback, useEffect, useState } from 'react';
import type { SupportedLanguage } from '../../../shared/types';

export function useSpeechSynthesis(language: SupportedLanguage, muted: boolean) {
  const isSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const [isSpeaking, setIsSpeaking] = useState(false);

  // Pre-warm system speech synthesis voices on mount to eliminate first-utterance lag
  useEffect(() => {
    if (!isSupported) return;
    window.speechSynthesis.getVoices();
    const onVoicesChanged = () => {
      window.speechSynthesis.getVoices();
    };
    window.speechSynthesis.addEventListener?.('voiceschanged', onVoicesChanged);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', onVoicesChanged);
    };
  }, [isSupported]);

  useEffect(() => {
    if (muted && isSupported) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
    }
  }, [muted, isSupported]);

  const stopSpeaking = useCallback(() => {
    if (!isSupported) return;
    window.speechSynthesis.cancel();
    setIsSpeaking(false);
  }, [isSupported]);

  const speak = useCallback(
    (text: string) => {
      if (muted || !isSupported || !text.trim()) return;
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = language;
        utterance.rate = 1.05;
        utterance.pitch = 1.0;

        const voices = window.speechSynthesis.getVoices();
        const preferred =
          voices.find((v) => v.lang.toLowerCase() === language.toLowerCase()) ||
          voices.find((v) => v.lang.toLowerCase().startsWith(language.slice(0, 2).toLowerCase())) ||
          voices.find((v) => v.lang.toLowerCase().includes('in'));
        if (preferred) {
          utterance.voice = preferred;
        }

        utterance.onstart = () => setIsSpeaking(true);
        utterance.onend = () => setIsSpeaking(false);
        utterance.onerror = () => setIsSpeaking(false);

        window.speechSynthesis.speak(utterance);
      } catch {
        setIsSpeaking(false);
      }
    },
    [language, muted, isSupported]
  );

  return { isSupported, isSpeaking, speak, stopSpeaking };
}
