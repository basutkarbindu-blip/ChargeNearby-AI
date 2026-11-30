import { useCallback, useEffect, useRef, useState } from 'react'
import { completeDiscovery, createInitialConversation, failDiscovery, handleUserMessage } from './conversation.js'
import { findNearbyChargingStations, geocodePlace } from './openStreetMap.js'
import { selectNaturalEnglishVoice, sentencePauseMs, splitSpeechSentences } from './speechOutput.js'

function speechErrorMessage(code) {
  if (code === 'not-allowed' || code === 'service-not-allowed') return 'Microphone permission was denied. Allow microphone access for this site, then try again—or type your reply.'
  if (code === 'audio-capture') return 'No microphone was found. Connect or enable one, or type your reply.'
  if (code === 'no-speech') return 'I did not hear speech. Tap the microphone and try again, or type your reply.'
  if (code === 'network') return 'The browser speech service could not be reached. Check your connection or type your reply.'
  if (code === 'aborted') return 'Voice input stopped. Tap the microphone to try again or type your reply.'
  return 'Voice input could not start. Check site microphone permissions or type your reply.'
}

function appendTranscript(current, next) {
  const cleanNext = next.trim()
  if (!cleanNext) return current
  return current ? `${current} ${cleanNext}` : cleanNext
}

export function useChargingAssistant() {
  const [conversation, setConversation] = useState(createInitialConversation)
  const [draft, setDraft] = useState('')
  const [status, setStatus] = useState('idle')
  const [statusMessage, setStatusMessage] = useState('')
  const [pendingUserMessage, setPendingUserMessage] = useState(null)
  const [liveTranscript, setLiveTranscript] = useState('')
  const [speechSupported] = useState(() => typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition))
  const [speechSynthesisSupported] = useState(() => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function')
  const [spokenResponsesEnabled, setSpokenResponsesEnabled] = useState(true)
  const [spokenResponseVoiceName, setSpokenResponseVoiceName] = useState('Selecting browser voice…')
  const stateRef = useRef(conversation)
  const statusRef = useRef(status)
  const recognitionRef = useRef(null)
  const recognitionConstructorRef = useRef(null)
  const recordingActiveRef = useRef(false)
  const finalizingRecordingRef = useRef(false)
  const recordingSessionRef = useRef(0)
  const finalTranscriptRef = useRef('')
  const interimTranscriptRef = useRef('')
  const startRecognitionRef = useRef(null)
  const finishRecordingRef = useRef(null)
  const sendMessageRef = useRef(null)
  const spokenResponsesEnabledRef = useRef(true)
  const assistantMessageCursorRef = useRef(conversation.messages.length)
  const speechQueueRef = useRef([])
  const speechSessionRef = useRef(0)
  const speakNextRef = useRef(null)
  const speechVoicesRef = useRef([])
  const speechPauseTimerRef = useRef(null)
  const discoverySessionRef = useRef(0)
  const processingTimerRef = useRef(null)
  const responseTimerRef = useRef(null)

  const updateStatus = useCallback((nextStatus, message = '') => {
    if (nextStatus !== 'idle') window.clearTimeout(responseTimerRef.current)
    statusRef.current = nextStatus
    setStatus(nextStatus)
    setStatusMessage(message)
  }, [])

  const commit = useCallback((next) => {
    stateRef.current = next
    setConversation(next)
  }, [])

  const cancelAssistantSpeech = useCallback(() => {
    speechSessionRef.current += 1
    speechQueueRef.current = []
    window.clearTimeout(speechPauseTimerRef.current)
    if (speechSynthesisSupported) window.speechSynthesis.cancel()
  }, [speechSynthesisSupported])

  const speakNext = useCallback((sessionId) => {
    if (sessionId !== speechSessionRef.current || !spokenResponsesEnabledRef.current || !speechQueueRef.current.length) return
    const text = speechQueueRef.current.shift()
    const utterance = new window.SpeechSynthesisUtterance(text)
    const voice = selectNaturalEnglishVoice(speechVoicesRef.current.length ? speechVoicesRef.current : window.speechSynthesis.getVoices())
    utterance.voice = voice
    utterance.lang = voice?.lang || 'en-IN'
    utterance.rate = 0.94
    utterance.pitch = 1.02
    utterance.volume = 0.92
    if (voice?.name) setSpokenResponseVoiceName(voice.name)
    utterance.onend = () => {
      if (sessionId !== speechSessionRef.current) return
      speechPauseTimerRef.current = window.setTimeout(() => speakNextRef.current?.(sessionId), sentencePauseMs(text))
    }
    utterance.onerror = (event) => {
      if (sessionId === speechSessionRef.current && event.error !== 'canceled' && event.error !== 'interrupted') {
        speechQueueRef.current = []
      }
    }
    window.speechSynthesis.speak(utterance)
  }, [])
  useEffect(() => { speakNextRef.current = speakNext }, [speakNext])

  useEffect(() => {
    if (!speechSynthesisSupported) return undefined
    const synthesis = window.speechSynthesis
    const refreshVoices = () => {
      speechVoicesRef.current = synthesis.getVoices()
      const voice = selectNaturalEnglishVoice(speechVoicesRef.current)
      setSpokenResponseVoiceName(voice?.name ?? 'Browser default voice (no English voice listed)')
    }
    refreshVoices()
    synthesis.addEventListener?.('voiceschanged', refreshVoices)
    return () => synthesis.removeEventListener?.('voiceschanged', refreshVoices)
  }, [speechSynthesisSupported])

  useEffect(() => {
    const newMessages = conversation.messages.slice(assistantMessageCursorRef.current)
    assistantMessageCursorRef.current = conversation.messages.length
    const newAssistantMessages = newMessages.filter((message) => message.role === 'assistant')
    if (!newAssistantMessages.length || !speechSynthesisSupported || !spokenResponsesEnabledRef.current) return

    window.speechSynthesis.cancel()
    window.clearTimeout(speechPauseTimerRef.current)
    speechSessionRef.current += 1
    speechQueueRef.current = newAssistantMessages.flatMap((message) => splitSpeechSentences(message.text))
    if (!speechQueueRef.current.length) return
    speakNextRef.current?.(speechSessionRef.current)
  }, [conversation.messages, speechSynthesisSupported])

  useEffect(() => {
    return () => {
      recordingActiveRef.current = false
      finalizingRecordingRef.current = false
      discoverySessionRef.current += 1
      recognitionRef.current?.abort()
      cancelAssistantSpeech()
      window.clearTimeout(processingTimerRef.current)
      window.clearTimeout(responseTimerRef.current)
    }
  }, [cancelAssistantSpeech])

  const toggleSpokenResponses = useCallback(() => {
    const nextEnabled = !spokenResponsesEnabledRef.current
    spokenResponsesEnabledRef.current = nextEnabled
    setSpokenResponsesEnabled(nextEnabled)
    if (!nextEnabled) cancelAssistantSpeech()
  }, [cancelAssistantSpeech])

  const showRespondingBriefly = useCallback(() => {
    updateStatus('responding', 'Assistant response ready.')
    window.clearTimeout(responseTimerRef.current)
    responseTimerRef.current = window.setTimeout(() => updateStatus('idle'), 900)
  }, [updateStatus])

  const runLocationSearch = useCallback(async (location) => {
    if (!location || !Number.isFinite(location.latitude) || !Number.isFinite(location.longitude)) {
      const message = 'I need a valid location to search. Enter a city, area, or latitude and longitude.'
      commit(failDiscovery(stateRef.current, message))
      showRespondingBriefly()
      return
    }
    const session = ++discoverySessionRef.current
    const current = stateRef.current
    commit({ ...current, details: { ...current.details, location }, discoveryState: 'loading', discoveryMessage: null, discoveryError: null, searchComplete: false, results: [], fromCache: false })
    updateStatus('processing', 'Searching OpenStreetMap for nearby charging stations…')
    try {
      const details = stateRef.current.details
      const { stations, fromCache } = await findNearbyChargingStations({
        latitude: location.latitude,
        longitude: location.longitude,
        radiusKm: details.maxDistanceKm ?? 10,
        chargingType: details.chargingType,
        connector: details.connector,
        onRetry: ({ attempt, total }) => {
          const message = `The first OpenStreetMap server is unavailable. Retrying with alternate server ${attempt + 1} of ${total}…`
          commit({ ...stateRef.current, discoveryState: 'retrying', discoveryMessage: message })
        },
      })
      if (session !== discoverySessionRef.current) return
      commit(completeDiscovery(stateRef.current, location, stations, fromCache))
      showRespondingBriefly()
    } catch (error) {
      if (session !== discoverySessionRef.current) return
      const message = error instanceof Error ? error.message : 'OpenStreetMap search failed. Please try again.'
      commit(failDiscovery(stateRef.current, message, location))
      showRespondingBriefly()
    }
  }, [commit, showRespondingBriefly, updateStatus])

  const requestDeviceLocation = useCallback(() => {
    updateStatus('processing', 'Requesting browser location permission…')
    if (!navigator.geolocation) {
      const message = 'This browser does not provide location access. Type a city or area in the chat, or enter coordinates.'
      commit(failDiscovery(stateRef.current, message))
      showRespondingBriefly()
      return
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        void runLocationSearch({
          label: 'Current location',
          source: 'device',
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        })
      },
      (error) => {
        const message = error.code === error.PERMISSION_DENIED
          ? 'Location permission was denied. Type a city or area in the chat, or enter latitude and longitude to search manually.'
          : error.code === error.TIMEOUT
            ? 'Getting your location timed out. Try again or enter a city, area, or coordinates manually.'
            : 'Your location is unavailable right now. Try again or enter a city, area, or coordinates manually.'
        commit(failDiscovery(stateRef.current, message))
        showRespondingBriefly()
      },
      { enableHighAccuracy: false, maximumAge: 0, timeout: 15_000 },
    )
  }, [commit, runLocationSearch, showRespondingBriefly, updateStatus])

  const requestManualLocation = useCallback(async () => {
    const location = stateRef.current.details.location
    try {
      updateStatus('processing', `Finding ${location?.label ?? 'that place'}…`)
      const geocoded = await geocodePlace(location?.query ?? location?.label ?? '')
      await runLocationSearch(geocoded)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Location could not be found. Try a different place or coordinates.'
      commit(failDiscovery(stateRef.current, message, location))
      showRespondingBriefly()
    }
  }, [commit, runLocationSearch, showRespondingBriefly, updateStatus])

  const retryLiveDiscovery = useCallback(() => {
    const current = stateRef.current
    const location = current.details.location
    commit({ ...current, results: [], searchComplete: false, discoveryState: 'idle', discoveryError: null, discoveryMessage: null })
    if (location && Number.isFinite(location.latitude) && Number.isFinite(location.longitude)) runLocationSearch(location)
    else if (location?.query || location?.source === 'manual-place') requestManualLocation()
    else requestDeviceLocation()
  }, [commit, requestDeviceLocation, requestManualLocation, runLocationSearch])

  const sendMessage = useCallback((text = draft, source = 'text') => {
    const cleanText = text.trim()
    if (!cleanText || statusRef.current === 'processing') return
    if (source !== 'voice' && (recordingActiveRef.current || finalizingRecordingRef.current)) {
      recordingActiveRef.current = false
      finalizingRecordingRef.current = false
      recordingSessionRef.current += 1
      const activeRecognition = recognitionRef.current
      recognitionRef.current = null
      activeRecognition?.abort()
      setLiveTranscript('')
    }
    setDraft('')
    setLiveTranscript('')
    setPendingUserMessage({ text: cleanText, source })
    updateStatus('processing', 'Understanding your request…')
    window.clearTimeout(processingTimerRef.current)
    processingTimerRef.current = window.setTimeout(() => {
      const result = handleUserMessage(stateRef.current, cleanText, source)
      commit(result.state)
      setPendingUserMessage(null)
      if (result.effect === 'get-location') requestDeviceLocation()
      else if (result.effect === 'geocode-location') requestManualLocation()
      else if (result.effect === 'search-location') runLocationSearch(stateRef.current.details.location)
      else showRespondingBriefly()
    }, 220)
  }, [commit, draft, requestDeviceLocation, requestManualLocation, runLocationSearch, showRespondingBriefly, updateStatus])

  useEffect(() => { sendMessageRef.current = sendMessage }, [sendMessage])

  const finishRecording = (sessionId) => {
    if (sessionId !== recordingSessionRef.current || !finalizingRecordingRef.current) return
    finalizingRecordingRef.current = false
    const completeText = appendTranscript(finalTranscriptRef.current, interimTranscriptRef.current)
    interimTranscriptRef.current = ''
    if (!completeText) {
      setLiveTranscript('')
      updateStatus('error', 'No words were recognized. Tap the microphone to try again, or type your reply.')
      return
    }
    setLiveTranscript(completeText)
    sendMessageRef.current?.(completeText, 'voice')
  }

  const startRecognitionInstance = (sessionId) => {
    if (!recordingActiveRef.current || sessionId !== recordingSessionRef.current || recognitionRef.current) return
    const SpeechRecognition = recognitionConstructorRef.current
    if (!SpeechRecognition) {
      recordingActiveRef.current = false
      updateStatus('unsupported', 'Speech recognition is not supported in this browser. Type your response in the chat box.')
      return
    }

    try {
      const recognition = new SpeechRecognition()
      const finalizedIndexes = new Set()
      recognition.lang = 'en-IN'
      recognition.continuous = true
      recognition.interimResults = true
      recognition.maxAlternatives = 1
      recognitionRef.current = recognition

      recognition.onresult = (event) => {
        if (sessionId !== recordingSessionRef.current) return
        const interimParts = []
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const result = event.results[index]
          const phrase = result[0]?.transcript?.trim() ?? ''
          if (result.isFinal) {
            if (phrase && !finalizedIndexes.has(index)) {
              finalizedIndexes.add(index)
              finalTranscriptRef.current = appendTranscript(finalTranscriptRef.current, phrase)
            }
          } else if (phrase) {
            interimParts.push(phrase)
          }
        }
        interimTranscriptRef.current = interimParts.join(' ').trim()
        setLiveTranscript(appendTranscript(finalTranscriptRef.current, interimTranscriptRef.current))
      }

      recognition.onerror = (event) => {
        if (sessionId !== recordingSessionRef.current) return
        if (event.error === 'no-speech' && recordingActiveRef.current) return
        recordingActiveRef.current = false
        finalizingRecordingRef.current = false
        updateStatus('error', speechErrorMessage(event.error))
      }

      recognition.onend = () => {
        if (sessionId !== recordingSessionRef.current || recognitionRef.current !== recognition) return
        recognitionRef.current = null

        if (recordingActiveRef.current) {
          // Some browsers end a recognition segment after silence despite continuous mode.
          // Keep the same user recording session alive and resume without clearing its transcript.
          finalTranscriptRef.current = appendTranscript(finalTranscriptRef.current, interimTranscriptRef.current)
          interimTranscriptRef.current = ''
          setLiveTranscript(finalTranscriptRef.current)
          updateStatus('listening', 'Still listening. Continue speaking, then tap Stop listening to send your request.')
          startRecognitionRef.current?.(sessionId)
          return
        }

        if (finalizingRecordingRef.current) finishRecordingRef.current?.(sessionId)
      }

      recognition.start()
    } catch {
      recognitionRef.current = null
      recordingActiveRef.current = false
      finalizingRecordingRef.current = false
      updateStatus('error', 'The microphone could not start. Check site permissions or type your response.')
    }
  }

  useEffect(() => {
    startRecognitionRef.current = startRecognitionInstance
    finishRecordingRef.current = finishRecording
  })

  const startOrStopVoice = useCallback(() => {
    if (recordingActiveRef.current) {
      const sessionId = recordingSessionRef.current
      recordingActiveRef.current = false
      finalizingRecordingRef.current = true
      updateStatus('finalizing', 'Finishing your recording and preparing the recognized words…')
      if (!recognitionRef.current) {
        finishRecordingRef.current?.(sessionId)
        return
      }
      try {
        recognitionRef.current?.stop()
      } catch {
        // The browser may already be delivering its final onend event; let that event finish the transcript.
      }
      return
    }

    if (finalizingRecordingRef.current || statusRef.current === 'processing') return
    if (recognitionRef.current) {
      updateStatus('error', 'The previous microphone session is still closing. Try again in a moment, or type your reply.')
      return
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SpeechRecognition) {
      updateStatus('unsupported', 'Speech recognition is not supported in this browser. Type your response in the chat box.')
      return
    }

    cancelAssistantSpeech()
    recognitionConstructorRef.current = SpeechRecognition
    recordingSessionRef.current += 1
    recordingActiveRef.current = true
    finalizingRecordingRef.current = false
    finalTranscriptRef.current = ''
    interimTranscriptRef.current = ''
    setLiveTranscript('')
    updateStatus('listening', 'Listening… speak at your pace. Tap Stop listening when you are finished.')
    startRecognitionRef.current?.(recordingSessionRef.current)
  }, [cancelAssistantSpeech, updateStatus])

  return {
    conversation,
    draft,
    setDraft,
    sendMessage,
    startOrStopVoice,
    retryLiveDiscovery,
    status,
    statusMessage,
    pendingUserMessage,
    liveTranscript,
    speechSupported,
    speechSynthesisSupported,
    spokenResponsesEnabled,
    spokenResponseVoiceName,
    toggleSpokenResponses,
  }
}
