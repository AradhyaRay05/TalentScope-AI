import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  ScrollView,
  Animated,
  Easing,
  Platform,
  useWindowDimensions,
  StyleSheet
} from 'react-native';
import { MaterialIcons as Icon } from '@expo/vector-icons';
import { Colors, Typography, Spacing, Glass } from '../../theme/colors';
import { CONTAINER_MAX, useHeaderPaddingTop } from '../../theme/useResponsive';
import SkeletonOverlay from '../../components/SkeletonOverlay';
import BrandLogo from '../../components/BrandLogo';
import AppFooter from '../../components/AppFooter';
import {
  API_BASE_URL,
  createAssessment,
  updateAssessmentStatus,
  analyzeAssessment,
  analyzeLiveFrame,
  LiveFrameTelemetry,
  getAiModels,
  getProfile
} from '../../services/api';
import { useIsOnline, useNetworkStatus } from '../../hooks/useConnectivity';
import {
  addQueuedAssessment,
  getQueuedAssessments,
  removeQueuedAssessment,
  updateQueuedAssessment,
  QueuedAssessment,
  QueuedSyncStatus
} from '../../services/assessmentQueue';
import { retryFailedSync, subscribeSyncEvents } from '../../services/syncEngine';
import { saveRecording, assertEnoughStorageForRecording } from '../../services/storageManager';
import { loadSessionUser } from '../../services/session';
import { ACTIVE_SPORTS, ActiveSport, SPORT_TO_TEST_TYPE, isActiveSport } from '../../constants/sports';

const CAMERA_IMG =
  'https://lh3.googleusercontent.com/aida-public/AB6AXuCPfv8hPZ4F0uI7AhmV451JN0RxNDOP-pH5hhtnjfAoi0wNI_ZSFfcDnJQQLINwM6BzFJ8Wuo6S75rwi_BPzF3y6PErI8hr_HKlti0Dl_vjSREIKqS9I8mY_IH9tK3ZsB77emud_f_cqZ60Q6cnWIHK8Wh84MH57cmKzxTLZjFIkZ9_sPbQxbt9oOiC_Jgz6YnhNPZJ-DD_a-O-V5h_46UN_yDzBThw3zexTROYykcTVftjKs8RSuafFVZ-SxI_whXe5-siJMMM9mg';

interface SampleOption {
  variant: string;
  label: string;
}

interface TestTypeOption {
  value: string;
  label: string;
  sport: ActiveSport;
  aiModel: boolean;
  blurb: string;
  samples: SampleOption[];
}

const TEST_TYPES: TestTypeOption[] = [
  {
    value: 'pushup_track',
    label: 'Push-Up Track AI',
    sport: 'Push-Up Track',
    aiModel: true,
    blurb:
      'Side-view MediaPipe push-up counter scoring elbow depth (<=90°), plank alignment (175-180°), and full top lockout.',
    samples: [{ variant: 'default', label: 'Demo Workout Video' }]
  },
  {
    value: 'sprint_100m',
    label: '100m Sprint AI',
    sport: '100m Sprint',
    aiModel: true,
    blurb:
      'Random Forest sprint evaluator scoring trunk lean, knee drive, stride symmetry, injury risk, and anti-cheat validity.',
    samples: [
      { variant: 'elite', label: 'Elite Demo' },
      { variant: 'amateur', label: 'Amateur Demo' }
    ]
  },
  {
    value: 'running_800m',
    label: '800m Running AI',
    sport: '800m Running',
    aiModel: true,
    blurb:
      'Side-profile 800m biomechanics check detecting overstriding braking load, 20th-percentile knee flexion, and torso lean.',
    samples: []
  },
  {
    value: 'shotput',
    label: 'Shotput Technique AI',
    sport: 'Shotput',
    aiModel: true,
    blurb:
      'Evaluates peak release angle (38-42°), power-position rear knee bend, and elbow-drop throwing foul/injury risk.',
    samples: []
  }
];

const SPORTS = [...ACTIVE_SPORTS];

const STEPS = [
  {
    title: 'Positioning',
    text: 'Stand inside the dashed frame. Ensure your full body is visible from head to toe.'
  },
  {
    title: 'The Movement',
    text: 'Perform 5 slow, controlled repetitions on each side in clear lighting.'
  },
  {
    title: 'Completion',
    text: 'Step out of frame to finalize processing. Review your score and risk breakdown once ready.'
  }
];

export default function StartAssessmentScreen({ navigation }: any) {
  const [recording, setRecording] = useState(false);
  const [testType, setTestType] = useState(TEST_TYPES[0].value);
  const [sport, setSport] = useState(SPORTS[0]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [selectedVideo, setSelectedVideo] = useState<{
    blob: Blob;
    name: string;
    sizeMb: string;
    mimeType: string;
  } | null>(null);
  const [selectedSampleVariant, setSelectedSampleVariant] = useState<string | null>(null);
  const [sampleDirectFallback, setSampleDirectFallback] = useState(false);
  const [blobPreviewUrl, setBlobPreviewUrl] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraRecording, setCameraRecording] = useState(false);
  const videoElRef = useRef<any>(null);
  const cameraStreamRef = useRef<any>(null);
  const mediaRecorderRef = useRef<any>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const liveTelemetryInFlightRef = useRef(false);
  const [liveTelemetry, setLiveTelemetry] = useState<
    (LiveFrameTelemetry & { resolution?: string; fps?: number | null }) | null
  >(null);
  const [aiEngineStatus, setAiEngineStatus] = useState<'checking' | 'online' | 'offline'>('checking');
  const [analysisPhaseLabel, setAnalysisPhaseLabel] = useState<string | null>(null);
  const networkStatus = useNetworkStatus();
  const isOnline = useIsOnline();
  const [athleteId, setAthleteId] = useState<string | null>(null);
  const [offlineSaved, setOfflineSaved] = useState<{ pendingCount: number } | null>(null);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [queueItems, setQueueItems] = useState<QueuedAssessment[]>([]);
  const [retrying, setRetrying] = useState(false);
  const createdKeyRef = useRef('');
  /**
   * How the in-progress recording must be finished. 'offline' is STICKY: a
   * recording started offline is saved locally even if connectivity returns
   * mid-recording (otherwise the capture would be silently discarded).
   */
  const recordingModeRef = useRef<'online' | 'offline' | null>(null);
  /** Double-submit guard for the local save path */
  const savingRef = useRef(false);
  const pulse = useRef(new Animated.Value(1)).current;
  const [elapsedMs, setElapsedMs] = useState(0);
  const { width } = useWindowDimensions();
  const isMd = width >= 768;
  const isLg = width >= 1024;
  const headerTop = useHeaderPaddingTop();
  const padH = isMd ? Spacing.marginDesktop : Spacing.marginMobile;

  const selectedTest = TEST_TYPES.find(t => t.value === testType) || TEST_TYPES[0];

  useEffect(() => {
    let active = true;
    // Offline-safe athlete reference from cached session
    loadSessionUser()
      .then(u => {
        if (active && u?._id) setAthleteId(String(u._id));
      })
      .catch(() => {});
    (async () => {
      try {
        const res = await getProfile();
        const user = res?.data?.user ?? res?.data ?? res?.user ?? {};
        const uid = user?._id ? String(user._id) : null;
        const primarySport = user?.primarySport;
        if (active && typeof primarySport === 'string' && primarySport.trim()) {
          const match = SPORTS.find(s => s.toLowerCase() === primarySport.toLowerCase());
          if (match) {
            setSport(match);
            if (isActiveSport(match)) {
              const mappedType = SPORT_TO_TEST_TYPE[match];
              const opt = TEST_TYPES.find(t => t.value === mappedType);
              if (opt) {
                setTestType(opt.value);
              }
            }
          }
        }
        if (active && uid) setAthleteId(uid);
      } catch {}
    })();
    const pollAi = () => {
      getAiModels()
        .then((res: any) => {
          if (!active) return;
          const online = Boolean(res?.aiServiceReachable);
          setAiEngineStatus(online ? 'online' : 'offline');
        })
        .catch(() => {
          if (active) setAiEngineStatus('offline');
        });
    };
    pollAi();
    const aiTimer = setInterval(pollAi, 6000);
    return () => {
      active = false;
      clearInterval(aiTimer);
    };
  }, []);

  // Pending-sync badge count + live sync status list
  const refreshQueue = useCallback(() => {
    getQueuedAssessments()
      .then(q => {
        setQueueItems(q);
        setPendingSyncCount(q.filter(x => x.syncStatus !== 'completed').length);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    refreshQueue();
    const unsub = subscribeSyncEvents(() => refreshQueue());
    const iv = setInterval(refreshQueue, 10000);
    return () => {
      unsub();
      clearInterval(iv);
    };
  }, [refreshQueue, isOnline]);

  const failedCount = queueItems.filter(q => q.syncStatus === 'failed').length;

  const onManualRetry = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      await retryFailedSync();
    } finally {
      setRetrying(false);
      refreshQueue();
    }
  };

  /**
   * Status copy (Phase 8). The chip is the short label; the body is
   * the user-facing state message. A locally-saved assessment is NEVER
   * described as analyzed/completed.
   */
  const syncChipFor = (status: QueuedSyncStatus): { text: string; color: string } => {
    switch (status) {
      case 'uploading': return { text: 'UPLOADING', color: Colors.secondary };
      case 'processing': return { text: 'PROCESSING', color: Colors.secondary };
      case 'completed': return { text: 'SYNCED', color: '#009844' };
      case 'failed': return { text: 'FAILED', color: Colors.error };
      default: return { text: 'WAITING', color: '#b26a00' };
    }
  };

  const syncMessageFor = (item: QueuedAssessment, online: boolean): string => {
    switch (item.syncStatus) {
      case 'uploading':
        return 'Uploading assessment…';
      case 'processing':
        return 'Assessment uploaded. Analysis in progress.';
      case 'completed':
        return 'Assessment synced.';
      case 'failed':
        return item.error || 'Synchronization failed.';
      default: // pending
        return online
          ? 'Queued for upload…'
          : 'Assessment saved. It will sync when you\u2019re back online.';
    }
  };

  useEffect(() => {
    if (!recording) return undefined;
    const interval = setInterval(() => setElapsedMs(ms => ms + 100), 100);
    return () => clearInterval(interval);
  }, [recording]);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.4, duration: 1000, easing: Easing.linear, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 1000, easing: Easing.linear, useNativeDriver: true })
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const selectedOptionForTimer = recording || cameraRecording;
  useEffect(() => {
    if (!selectedOptionForTimer) return undefined;
    const iv = setInterval(() => setElapsedMs(ms => ms + 100), 100);
    return () => clearInterval(iv);
  }, [selectedOptionForTimer]);

  // Create and revoke object URL for uploaded / webcam-recorded video previews
  useEffect(() => {
    if (!selectedVideo || Platform.OS !== 'web' || typeof URL === 'undefined') {
      setBlobPreviewUrl(null);
      return undefined;
    }
    const url = URL.createObjectURL(selectedVideo.blob);
    setBlobPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [selectedVideo]);

  const stopWebcamStream = useCallback(() => {
    if (cameraStreamRef.current) {
      try {
        cameraStreamRef.current.getTracks().forEach((t: any) => t.stop());
      } catch {}
      cameraStreamRef.current = null;
    }
    if (videoElRef.current) {
      try {
        videoElRef.current.srcObject = null;
      } catch {}
    }
    setCameraActive(false);
    setCameraRecording(false);
  }, []);

  // Attach MediaStream to <video> whenever camera becomes active
  useEffect(() => {
    if (cameraActive && videoElRef.current && cameraStreamRef.current) {
      videoElRef.current.srcObject = cameraStreamRef.current;
    }
    return undefined;
  }, [cameraActive]);

  useEffect(() => {
    return () => {
      stopWebcamStream();
    };
  }, [stopWebcamStream]);

  const sampleStreamUrl = selectedSampleVariant
    ? sampleDirectFallback && __DEV__
      ? `${API_BASE_URL.replace(/:\d+\/api$/, ':8000')}/sample-video/${encodeURIComponent(testType)}?variant=${encodeURIComponent(selectedSampleVariant)}`
      : `${API_BASE_URL}/assessments/sample-video/${encodeURIComponent(testType)}?variant=${encodeURIComponent(selectedSampleVariant)}`
    : null;

  const activePreviewUrl: string | null = cameraActive
    ? null
    : blobPreviewUrl || sampleStreamUrl;

  // Measure real lighting, resolution, FPS, monocular distance (m), and joint angles from live video/camera frames
  useEffect(() => {
    const hasFeed = cameraActive || Boolean(activePreviewUrl);
    if (!hasFeed) {
      setLiveTelemetry(null);
      return undefined;
    }
    if (Platform.OS !== 'web' || typeof document === 'undefined') {
      return undefined;
    }

    let cancelled = false;
    const canvas = document.createElement('canvas');

    const sampleFrame = async () => {
      if (cancelled || liveTelemetryInFlightRef.current) return;
      const vid = videoElRef.current as HTMLVideoElement | null;
      if (!vid || vid.readyState < 2 || !vid.videoWidth || !vid.videoHeight) return;

      const srcW = vid.videoWidth;
      const srcH = vid.videoHeight;
      const targetW = 320;
      const targetH = Math.max(180, Math.round((targetW * srcH) / srcW));
      canvas.width = targetW;
      canvas.height = targetH;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      try {
        ctx.drawImage(vid, 0, 0, targetW, targetH);
      } catch {
        return;
      }

      // Measure frame luminance locally right away
      let localLux = 0;
      try {
        const pixels = ctx.getImageData(0, 0, targetW, targetH).data;
        let sumY = 0;
        const step = 16; // sample every 4th pixel (rgba=4 bytes) for minimal CPU cost
        let count = 0;
        for (let i = 0; i < pixels.length; i += step) {
          sumY += 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
          count++;
        }
        const avgLuma = count > 0 ? sumY / count : 0;
        localLux = Math.round(avgLuma * 3.8);
      } catch {}

      const streamTrack = cameraStreamRef.current?.getVideoTracks?.()?.[0];
      const trackSettings = streamTrack?.getSettings?.();
      const fpsVal =
        typeof trackSettings?.frameRate === 'number' && trackSettings.frameRate > 0
          ? trackSettings.frameRate
          : null;
      const resolutionStr = `${srcW}×${srcH}`;

      liveTelemetryInFlightRef.current = true;
      try {
        const jpegBlob = await new Promise<Blob | null>(resolve =>
          canvas.toBlob(b => resolve(b), 'image/jpeg', 0.72)
        );
        if (!jpegBlob || cancelled) return;
        const aiFrame = await analyzeLiveFrame(jpegBlob, testType);
        if (cancelled) return;

        if (aiFrame) {
          setLiveTelemetry(prev => {
            const smoothedDist =
              aiFrame.distanceMeters != null && prev?.distanceMeters != null
                ? Number((prev.distanceMeters * 0.35 + aiFrame.distanceMeters * 0.65).toFixed(2))
                : aiFrame.distanceMeters;
            let distStatus = aiFrame.distanceStatus;
            if (smoothedDist != null) {
              distStatus = smoothedDist < 1.3 ? 'Too Close' : smoothedDist <= 5.5 ? 'Good' : 'Too Far';
            }
            return {
              ...aiFrame,
              distanceMeters: smoothedDist,
              distanceStatus: distStatus,
              lightingLux: aiFrame.lightingLux || localLux,
              resolution: resolutionStr,
              fps: fpsVal
            };
          });
        } else {
          setLiveTelemetry(prev => ({
            poseDetected: prev?.poseDetected ?? false,
            fullBodyVisible: prev?.fullBodyVisible ?? false,
            anklesVisible: prev?.anklesVisible ?? false,
            distanceMeters: prev?.distanceMeters ?? null,
            distanceStatus: prev?.distanceStatus ?? 'Searching',
            distanceBasis: prev?.distanceBasis ?? null,
            lightingLux: localLux,
            lightingStatus: localLux < 140 ? 'Low Light' : localLux < 320 ? 'Dim' : 'Optimal',
            poseConfidencePct: prev?.poseConfidencePct ?? 0,
            elbowAngle: prev?.elbowAngle ?? null,
            kneeAngle: prev?.kneeAngle ?? null,
            spineAngle: prev?.spineAngle ?? null,
            width: srcW,
            height: srcH,
            resolution: resolutionStr,
            fps: fpsVal
          }));
        }
      } finally {
        liveTelemetryInFlightRef.current = false;
      }
    };

    const initialTimer = setTimeout(() => void sampleFrame(), 300);
    const iv = setInterval(() => void sampleFrame(), 850);
    return () => {
      cancelled = true;
      clearTimeout(initialTimer);
      clearInterval(iv);
      liveTelemetryInFlightRef.current = false;
    };
  }, [cameraActive, activePreviewUrl, testType]);

  const openWebcam = async () => {
    setError(null);
    setInfo(null);
    if (
      Platform.OS !== 'web' ||
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setError('Live camera recording requires a browser with camera permissions. You can still upload any .mp4/.mov video.');
      return;
    }
    try {
      stopWebcamStream();
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      cameraStreamRef.current = stream;
      setSelectedVideo(null);
      setSelectedSampleVariant(null);
      setCameraActive(true);
      setElapsedMs(0);
    } catch (e: any) {
      setError(
        `Could not open camera (${e?.message || 'permission denied'}). Use "Select Video (.mp4)" to pick a file instead.`
      );
    }
  };

  const beginWebcamRecording = () => {
    if (!cameraStreamRef.current || typeof MediaRecorder === 'undefined') {
      setError('Camera recording is unavailable in this browser. Please upload a video file.');
      return;
    }
    recordedChunksRef.current = [];
    setError(null);
    setElapsedMs(0);
    const preferredTypes = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
    const supportedMime = preferredTypes.find(t => MediaRecorder.isTypeSupported?.(t)) || '';
    const recorder = supportedMime
      ? new MediaRecorder(cameraStreamRef.current, { mimeType: supportedMime })
      : new MediaRecorder(cameraStreamRef.current);

    recorder.ondataavailable = (ev: any) => {
      if (ev?.data && ev.data.size > 0) {
        recordedChunksRef.current.push(ev.data);
      }
    };
    recorder.onstop = () => {
      const mime = recorder.mimeType || 'video/webm';
      const ext = mime.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(recordedChunksRef.current, { type: mime });
      setSelectedVideo({
        blob,
        name: `camera_${testType}_${Date.now()}.${ext}`,
        sizeMb: (blob.size / (1024 * 1024)).toFixed(2),
        mimeType: mime
      });
      setSelectedSampleVariant(null);
      stopWebcamStream();
    };
    mediaRecorderRef.current = recorder;
    recorder.start(250);
    setCameraRecording(true);
  };

  const stopWebcamRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      stopWebcamStream();
    }
  };

  const finishOfflineSave = async () => {
    if (savingRef.current) return; // double-submit guard (rapid STOP taps)
    savingRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      if (!athleteId) throw new Error('Athlete profile not loaded yet. Please retry.');
      if (!createdKeyRef.current) createdKeyRef.current = `${athleteId}:${testType}:${Date.now()}`;

      // 1. Queue the entry first (durable, idempotency-keyed).
      const entry = await addQueuedAssessment({
        athleteId,
        sport,
        testType,
        category: sport,
        idempotencyKey: createdKeyRef.current
      });
      // 2. Persist the recording via storageManager: atomic write, stable
      //    filename derived from the entry key + localId, integrity verified.
      const saved = await saveRecording(entry.idempotencyKey, entry.localId, {
        kind: 'talentscope-offline-recording',
        recordedAt: new Date().toISOString(),
        durationMs: elapsedMs,
        sport,
        testType
      });
      if (saved.ok && saved.uri) {
        await updateQueuedAssessment(entry.localId, { localVideoUri: saved.uri });
      } else if (saved.error && saved.error !== 'insufficient_storage') {
        // Recording could not be persisted: keep the queue entry metadata-only
        // (sync still possible) but surface the failure honestly.
        setError(`Assessment saved, but the recording could not be stored (${saved.message || 'unknown error'}). It will sync without video data.`);
      } else if (saved.error === 'insufficient_storage') {
        // Not enough space to keep any recording: roll back the queue entry so
        // the user does not end up with a phantom "saved" assessment.
        await removeQueuedAssessment(entry.localId);
        throw new Error(saved.message || 'Not enough storage on this device.');
      }

      const q = await getQueuedAssessments();
      const pending = q.filter(x => x.syncStatus !== 'completed').length;
      setPendingSyncCount(pending);
      setQueueItems(q); // show the pending-sync card immediately (offline there are no sync events to trigger refresh)
      // Clear status: SAVED LOCALLY ONLY — not analyzed, not completed.
      setOfflineSaved({ pendingCount: pending });
      setRecording(false);
      setElapsedMs(0);
      recordingModeRef.current = null;
    } catch (e) {
      setRecording(false);
      setElapsedMs(0);
      recordingModeRef.current = null;
      const msg = e instanceof Error ? e.message : 'Local save failed';
      setError(
        msg.includes('Duplicate')
          ? 'This assessment is already saved offline.'
          : `Offline save failed: ${msg}`
      );
    } finally {
      savingRef.current = false;
      setSubmitting(false);
    }
  };

  const startAssessment = async () => {
    if (submitting) return;
    setError(null);

    // OFFLINE: only switch to offline queue when connectivity is definitively 'offline'
    if (networkStatus === 'offline') {
      if (!athleteId) {
        setError('Profile still loading. Please try again in a moment.');
        return;
      }
      setSubmitting(true);
      try {
        // Fail fast: check available storage BEFORE the user records something
        // that cannot be stored (insufficient space surfaces up-front).
        await assertEnoughStorageForRecording();
        createdKeyRef.current = `${athleteId}:${testType}:${Date.now()}`;
        recordingModeRef.current = 'offline';
        setInfo('Offline — this assessment will be saved to your device and synced later');
        setRecording(true);
        setElapsedMs(0);
      } catch (e: any) {
        setError(e?.message || 'Not enough storage on this device. Free up space and try again.');
        recordingModeRef.current = null;
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const selectedOption = TEST_TYPES.find(t => t.value === testType) || TEST_TYPES[0];
    if (cameraActive) {
      if (cameraRecording) {
        stopWebcamRecording();
      } else {
        beginWebcamRecording();
      }
      return;
    }

    const shouldRunAi =
      Boolean(selectedVideo) || (selectedOption.aiModel && Boolean(selectedSampleVariant));

    if (selectedOption.aiModel && !shouldRunAi) {
      setInfo(
        `No video loaded yet for ${selectedOption.label}. Select a video file below, open your Camera, or choose a Demo clip first.`
      );
      handlePickVideo();
      return;
    }

    setSubmitting(true);
    setInfo(null);
    setAnalysisPhaseLabel('Creating assessment session...');
    try {
      const created = await createAssessment({
        sport,
        testType,
        category: sport,
        videoUrl: selectedVideo ? selectedVideo.name : null
      });
      const assessmentId = created?.data?._id;
      if (!assessmentId) {
        throw new Error('Assessment was created but no identifier was returned');
      }

      if (shouldRunAi) {
        setAnalysisPhaseLabel(`Running ${selectedOption.label} (MediaPipe + ML)...`);
        await analyzeAssessment(assessmentId, {
          testType,
          videoFile: selectedVideo?.blob || null,
          fileName: selectedVideo?.name || 'assessment.mp4',
          mimeType: selectedVideo?.mimeType || 'video/mp4',
          useSample: !selectedVideo && Boolean(selectedSampleVariant),
          sampleVariant: selectedSampleVariant || 'default'
        });
      } else {
        await updateAssessmentStatus(assessmentId, 'processing');
      }

      setRecording(false);
      setElapsedMs(0);
      recordingModeRef.current = null;
      navigation.navigate('AnalysisResults', { assessmentId });
    } catch (e: any) {
      setError(
        e instanceof Error ? e.message : 'Failed to analyze assessment. Please try again.'
      );
    } finally {
      setAnalysisPhaseLabel(null);
      setSubmitting(false);
    }
  };

  const handleSelectTestType = (nextType: string) => {
    const nextOption = TEST_TYPES.find(t => t.value === nextType) || TEST_TYPES[0];
    setTestType(nextOption.value);
    setSport(nextOption.sport);
    setSampleDirectFallback(false);
    setError(null);
    setInfo(null);
    if (nextOption.value !== testType) {
      setSelectedSampleVariant(null);
    }
  };

  const handleSelectSport = (nextSport: ActiveSport) => {
    setSport(nextSport);
    const mappedType = SPORT_TO_TEST_TYPE[nextSport];
    if (mappedType) {
      handleSelectTestType(mappedType);
    }
  };

  const handlePickVideo = () => {
    if (submitting) return;
    if (Platform.OS !== 'web' || typeof document === 'undefined') {
      setError('On native mobile builds, use a demo dataset video or attach a file URI.');
      return;
    }
    stopWebcamStream();
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'video/*,.mp4,.mov,.avi,.webm';
    input.style.display = 'none';
    const cleanup = () => {
      try {
        input.remove();
      } catch {}
    };
    input.onchange = () => {
      const file = input.files?.[0];
      cleanup();
      if (!file) return;
      setSelectedVideo({
        blob: file,
        name: file.name,
        sizeMb: (file.size / (1024 * 1024)).toFixed(2),
        mimeType: file.type || 'video/mp4'
      });
      setSampleDirectFallback(false);
      setSelectedSampleVariant(null);
      setError(null);
      setInfo(null);
    };
    (input as any).oncancel = cleanup;
    document.body.appendChild(input);
    input.click();
  };

  const onStopRecording = () => {
    // A recording STARTED offline is finished offline (sticky mode): network
    // returning mid-recording must not discard the capture or hit the API.
    if (recording && recordingModeRef.current === 'offline') {
      void finishOfflineSave();
      return;
    }
    setRecording(false);
    setElapsedMs(0);
    recordingModeRef.current = null;
  };

  /** User explicitly cancels the in-progress assessment: discard it entirely
   *  (nothing queued, nothing stored, no server call). */
  const onCancelRecording = () => {
    if (submitting) return;
    setRecording(false);
    setElapsedMs(0);
    recordingModeRef.current = null;
    createdKeyRef.current = '';
    setInfo(null);
    setError(null);
  };

  const formatTime = () => {
    const totalSeconds = Math.floor(elapsedMs / 1000);
    const mm = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
    const ss = String(totalSeconds % 60).padStart(2, '0');
    const cs = String(Math.floor((elapsedMs % 1000) / 10)).padStart(2, '0');
    return `${mm}:${ss}.${cs}`;
  };

  const hasLoadedVideo = Boolean(selectedVideo || selectedSampleVariant);

  const cameraCard = (
    <View style={[styles.cameraCard, isMd && { aspectRatio: 16 / 9 }, isLg && { aspectRatio: undefined, height: 325 }]}>
      {cameraActive && Platform.OS === 'web' ? (
        React.createElement('video', {
          ref: videoElRef,
          autoPlay: true,
          muted: true,
          playsInline: true,
          style: {
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            backgroundColor: '#000000'
          }
        })
      ) : activePreviewUrl && Platform.OS === 'web' ? (
        React.createElement('video', {
          key: activePreviewUrl,
          ref: videoElRef,
          src: activePreviewUrl,
          crossOrigin: 'anonymous',
          controls: true,
          autoPlay: true,
          loop: true,
          muted: true,
          playsInline: true,
          onError: () => {
            if (selectedSampleVariant && !blobPreviewUrl) {
              if (!sampleDirectFallback && __DEV__) {
                setSampleDirectFallback(true);
                return;
              }
              setSelectedSampleVariant(null);
              setError(
                `Could not load demo video preview for ${selectedTest.label}. Use "Select Video (.mp4)" or "Open Camera" instead.`
              );
              return;
            }
            setError('Could not play the selected video in this browser. Try a standard H.264 .mp4 clip.');
          },
          style: {
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            backgroundColor: '#000000'
          }
        })
      ) : (
        <>
          <Image source={{ uri: CAMERA_IMG }} style={styles.cameraImage} />
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <SkeletonOverlay variant="camera" animate />
          </View>
          <View pointerEvents="none" style={styles.guideWrap}>
            <View style={[styles.guideBox, recording && styles.guideBoxActive]}>
              <View style={styles.alignPill}>
                <Text style={styles.alignPillText}>LOAD VIDEO OR OPEN CAMERA</Text>
              </View>
            </View>
          </View>
        </>
      )}

      <View pointerEvents="none" style={styles.statusColumn}>
        {!isOnline ? (
          <View style={styles.offlineBadge}>
            <Icon name="wifi-off" size={12} color="#ffffff" />
            <Text style={styles.offlineBadgeText}>OFFLINE MODE</Text>
          </View>
        ) : null}
        <View style={styles.glassBadge}>
          <Icon name={cameraActive ? 'videocam' : activePreviewUrl ? 'movie' : 'videocam-off'} size={14} color={Colors.secondary} />
          <Text style={styles.badgeText}>
            {cameraRecording
              ? 'RECORDING WEBCAM...'
              : cameraActive
                ? 'CAMERA LIVE'
                : selectedVideo
                  ? `LOADED: ${selectedVideo.name}`
                  : selectedSampleVariant
                    ? `DEMO: ${selectedTest.label.toUpperCase()} (${selectedSampleVariant.toUpperCase()})`
                    : 'NO VIDEO LOADED'}
          </Text>
        </View>
        <View style={styles.glassBadge}>
          <Animated.View style={[styles.pulseDot, { opacity: pulse }]} />
          <Text style={styles.badgeText}>
            {submitting
              ? (analysisPhaseLabel || 'ANALYZING VIDEO...')
              : aiEngineStatus === 'online'
                ? 'AI ENGINE ONLINE • 4 MODELS READY'
                : 'CHECKING AI ENGINE...'}
          </Text>
        </View>
      </View>

      {(cameraActive || recording) && (
        <View pointerEvents="none" style={styles.timerBadge}>
          <Icon name="timer" size={14} color="#ffffff" />
          <Text style={styles.timerText}>{formatTime()}</Text>
        </View>
      )}

      {(cameraActive || !activePreviewUrl) && (
        <View style={styles.controlBar}>
          <View>
            <Text style={styles.detectionLabel}>DETECTION STATUS</Text>
            <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Icon
                  name={
                    liveTelemetry?.poseDetected
                      ? 'check-circle'
                      : cameraActive
                        ? 'hourglass-top'
                        : 'info-outline'
                  }
                  size={16}
                  color={
                    liveTelemetry?.poseDetected
                      ? Colors.tertiaryFixed
                      : Colors.secondaryFixed
                  }
                />
                <Text style={liveTelemetry?.poseDetected ? styles.detectionOk : styles.detectionOff}>
                  {liveTelemetry?.poseDetected
                    ? 'BODY FOUND'
                    : cameraActive
                      ? 'DETECTING BODY'
                      : hasLoadedVideo
                        ? 'VIDEO READY'
                        : 'SELECT VIDEO'}
                </Text>
              </View>
              {cameraActive ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Icon
                    name={liveTelemetry?.anklesVisible ? 'check-circle' : 'cancel'}
                    size={16}
                    color={
                      liveTelemetry?.anklesVisible
                        ? Colors.tertiaryFixed
                        : 'rgba(255,255,255,0.45)'
                    }
                  />
                  <Text style={liveTelemetry?.anklesVisible ? styles.detectionOk : styles.detectionOff}>
                    {liveTelemetry?.anklesVisible ? 'FULL BODY OK' : 'ANKLES NOT VISIBLE'}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md }}>
            <TouchableOpacity
              style={[styles.circleGlassBtn, submitting && styles.disabled]}
              disabled={submitting}
              onPress={cameraActive ? stopWebcamStream : handlePickVideo}
              accessibilityLabel={cameraActive ? 'Close camera' : 'Select video file'}
            >
              <Icon
                name={cameraActive ? 'close' : 'video-library'}
                size={22}
                color={cameraActive ? Colors.error : Colors.primary}
              />
            </TouchableOpacity>
            <TouchableOpacity
              activeOpacity={0.85}
              disabled={submitting}
              onPress={() => {
                if (networkStatus === 'offline') {
                  if (recording) onStopRecording();
                  else void startAssessment();
                  return;
                }
                if (cameraActive) {
                  if (cameraRecording) stopWebcamRecording();
                  else beginWebcamRecording();
                  return;
                }
                void openWebcam();
              }}
              style={[
                styles.recordBtn,
                (cameraRecording || recording) && styles.recordBtnStop,
                submitting && styles.disabled
              ]}
            >
              <Animated.View
                style={[
                  styles.recordDot,
                  (cameraRecording || recording) && { borderRadius: 2, backgroundColor: Colors.error, opacity: pulse }
                ]}
              />
              <Text style={styles.recordBtnText}>
                {submitting
                  ? 'ANALYZING...'
                  : cameraRecording
                    ? 'STOP REC'
                    : cameraActive
                      ? 'START REC'
                      : recording
                        ? 'STOP'
                        : 'OPEN CAMERA'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  );

  const offlineSavedCard = offlineSaved ? (
    <View style={[styles.cameraCard, styles.savedCard, isMd && { aspectRatio: undefined }]}>
      <Icon name="save" size={44} color={Colors.secondaryFixed ?? Colors.secondary} />
      <Text style={styles.savedTitle}>ASSESSMENT SAVED OFFLINE</Text>
      <Text style={styles.savedBody}>
        Assessment saved. It will sync when you're back online.{'\n'}It has not been analyzed yet — results
        will appear once it syncs and analysis finishes.
      </Text>
      <View style={styles.savedPill}>
        <Text style={styles.savedPillText}>
          WAITING FOR SYNC • {offlineSaved.pendingCount} PENDING
        </Text>
      </View>
      <TouchableOpacity
        style={[styles.recordBtn, submitting && styles.disabled]}
        disabled={submitting}
        onPress={() => setOfflineSaved(null)}
      >
        <Text style={styles.recordBtnText}>RECORD ANOTHER</Text>
      </TouchableOpacity>
    </View>
  ) : null;


  const validationItems = (() => {
    const hasFeed = cameraActive || Boolean(activePreviewUrl);
    const lightText = hasFeed
      ? liveTelemetry
        ? `${liveTelemetry.lightingStatus} (${liveTelemetry.lightingLux} lx)`
        : 'Measuring...'
      : 'Waiting for clip';
    const lightWarn = liveTelemetry?.lightingStatus === 'Low Light';

    const distVal = liveTelemetry?.distanceMeters;
    const distText = hasFeed
      ? distVal != null
        ? `${distVal.toFixed(2)} m - ${liveTelemetry?.distanceStatus}`
        : liveTelemetry?.poseDetected === false
          ? 'Searching pose...'
          : 'Measuring...'
      : 'Open Camera / File';
    const distGood = distVal != null && liveTelemetry?.distanceStatus === 'Good';
    const distBad = distVal != null && liveTelemetry?.distanceStatus !== 'Good';

    const captureText = cameraActive
      ? liveTelemetry?.resolution
        ? `${liveTelemetry.resolution}${liveTelemetry.fps ? ` • ${Math.round(liveTelemetry.fps)} fps` : ''}`
        : 'Webcam Active'
      : activePreviewUrl
        ? liveTelemetry?.resolution
          ? `${liveTelemetry.resolution} • Loaded`
          : selectedVideo
            ? `${selectedVideo.sizeMb} MB Ready`
            : 'Demo Clip Ready'
        : 'No Source';

    return [
      {
        icon: 'light-mode' as const,
        iconColor: lightWarn ? Colors.error : Colors.secondary,
        iconBg: lightWarn ? 'rgba(186,26,26,0.14)' : 'rgba(87,223,254,0.2)',
        label: 'LIGHTING',
        value: lightText
      },
      {
        icon: 'straighten' as const,
        iconColor: distGood
          ? Colors.onTertiaryContainer
          : distBad
            ? Colors.error
            : Colors.onSurfaceVariant,
        iconBg: distGood
          ? 'rgba(74,225,118,0.2)'
          : distBad
            ? 'rgba(186,26,26,0.14)'
            : 'rgba(198,198,205,0.25)',
        label: 'DISTANCE',
        value: distText
      },
      {
        icon: 'devices' as const,
        iconColor: Colors.primary,
        iconBg: 'rgba(218,226,253,0.35)',
        label: 'CAPTURE',
        value: captureText
      }
    ];
  })();

  const validationGrid = (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.md }}>
      {validationItems.map(v => (
        <View key={v.label} style={[styles.validationCard, isMd && { flex: 1, minWidth: 0 }]}>
          <View style={[styles.validationIconBox, { backgroundColor: v.iconBg }]}>
            <Icon name={v.icon} size={24} color={v.iconColor} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.validationLabel}>{v.label}</Text>
            <Text style={styles.validationValue} numberOfLines={1}>{v.value}</Text>
          </View>
        </View>
      ))}
    </View>
  );

  const stepsList = (
    <View style={{ gap: isLg ? Spacing.sm : Spacing.md }}>
      {STEPS.map((step, i) => (
        <View key={step.title} style={{ flexDirection: 'row', gap: Spacing.sm, alignItems: 'flex-start' }}>
          <View style={[styles.stepNumberCircle, isLg && { width: 24, height: 24, borderRadius: 12 }]}>
            <Text style={[styles.stepNumberText, isLg && { fontSize: 11 }]}>{i + 1}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.stepTitle, isLg && { fontSize: 14, lineHeight: 18, marginBottom: 2 }]}>
              {step.title}
            </Text>
            <Text style={[styles.stepBody, isLg && { fontSize: 12, lineHeight: 16 }]}>{step.text}</Text>
          </View>
        </View>
      ))}
    </View>
  );

  const stepsCard = (
    <View style={[styles.infoCard, { flex: 1, justifyContent: 'center' }]}>
      <Text style={[styles.cardCapsLabel, { marginBottom: Spacing.sm }]}>ASSESSMENT GUIDE</Text>
      {stepsList}
    </View>
  );

  const assessmentCard = (
    <View style={styles.infoCard}>
      <Text style={[styles.currentLabel, isLg && { marginBottom: Spacing.sm }]}>CURRENT ASSESSMENT</Text>

      <Text style={[Typography.labelCaps, { fontSize: 10, color: Colors.onSurfaceVariant, marginBottom: Spacing.sm }]}>
        TEST TYPE (AI MODEL)
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm }}>
        {TEST_TYPES.map(t => {
          const active = t.value === testType;
          return (
            <TouchableOpacity
              key={t.value}
              disabled={submitting}
              onPress={() => handleSelectTestType(t.value)}
              style={[styles.chip, active && styles.chipActive]}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{t.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text
        style={[
          Typography.labelCaps,
          { fontSize: 10, color: Colors.onSurfaceVariant, marginTop: Spacing.md, marginBottom: Spacing.sm }
        ]}
      >
        SPORT
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm }}>
        {SPORTS.map(s => {
          const active = s === sport;
          return (
            <TouchableOpacity
              key={s}
              disabled={submitting}
              onPress={() => handleSelectSport(s)}
              style={[styles.sportChip, active && styles.chipActive]}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{s}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={[isMd ? Typography.headlineLg : Typography.headlineLgMobile, isLg && { fontSize: 22, lineHeight: 28 }, { marginTop: isLg ? Spacing.md : Spacing.lg }]}>
        {selectedTest.label}
      </Text>
      <Text style={[Typography.bodyMd, { color: Colors.onSurfaceVariant, marginTop: isLg ? 4 : Spacing.sm, lineHeight: isLg ? 20 : 26 }]}>
        {selectedTest.blurb} Your session is stored with a unique code and tracked end-to-end.
      </Text>

      <View style={styles.aiSourceBox}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: Spacing.sm }}>
          <Text style={[Typography.labelCaps, { fontSize: 10, color: Colors.primary }]}>
            VIDEO INPUT & AI SOURCE
          </Text>
          <View
            style={[
              styles.enginePill,
              aiEngineStatus === 'online' ? styles.enginePillOnline : styles.enginePillWarn
            ]}
          >
            <Text
              style={[
                styles.enginePillText,
                { color: aiEngineStatus === 'online' ? Colors.onTertiaryContainer : Colors.onSurfaceVariant }
              ]}
            >
              {aiEngineStatus === 'online'
                ? 'FASTAPI AI ONLINE'
                : aiEngineStatus === 'checking'
                  ? 'CHECKING ENGINE...'
                  : 'AI ENGINE OFFLINE'}
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, alignItems: 'center' }}>
          <TouchableOpacity
            style={[styles.uploadVideoBtn, submitting && styles.disabled]}
            disabled={submitting}
            onPress={handlePickVideo}
          >
            <Icon name="video-library" size={16} color={Colors.onPrimary} />
            <Text style={styles.uploadVideoBtnText}>
              {selectedVideo ? 'Change Video' : 'Select Video (.mp4)'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.chip, cameraActive && styles.chipActive]}
            disabled={submitting}
            onPress={() => (cameraActive ? stopWebcamStream() : void openWebcam())}
          >
            <Text style={[styles.chipText, cameraActive && styles.chipTextActive]}>
              {cameraActive ? 'Close Camera' : 'Open Camera'}
            </Text>
          </TouchableOpacity>

          {selectedTest.samples.map(sample => {
            const activeSample = !selectedVideo && !cameraActive && selectedSampleVariant === sample.variant;
            return (
              <TouchableOpacity
                key={sample.variant}
                disabled={submitting}
                onPress={() => {
                  stopWebcamStream();
                  setSelectedVideo(null);
                  setSampleDirectFallback(false);
                  setSelectedSampleVariant(sample.variant);
                  setError(null);
                  setInfo(null);
                }}
                style={[styles.chip, activeSample && styles.chipActive]}
              >
                <Text style={[styles.chipText, activeSample && styles.chipTextActive]}>
                  {sample.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {selectedVideo ? (
          <View style={styles.selectedFileRow}>
            <Icon name="movie" size={16} color={Colors.primary} />
            <Text style={styles.selectedFileText} numberOfLines={1}>
              {`${selectedVideo.name} (${selectedVideo.sizeMb} MB)`}
            </Text>
            <TouchableOpacity
              disabled={submitting}
              onPress={() => {
                setSelectedVideo(null);
                setSelectedSampleVariant(null);
              }}
            >
              <Text style={styles.clearFileText}>Clear</Text>
            </TouchableOpacity>
          </View>
        ) : selectedSampleVariant ? (
          <View style={styles.selectedFileRow}>
            <Icon name="play-circle-outline" size={16} color={Colors.secondary} />
            <Text style={styles.selectedFileText} numberOfLines={1}>
              {`Demo clip loaded: ${selectedTest.label} (${selectedSampleVariant})`}
            </Text>
            <TouchableOpacity
              disabled={submitting}
              onPress={() => setSelectedSampleVariant(null)}
            >
              <Text style={styles.clearFileText}>Clear</Text>
            </TouchableOpacity>
          </View>
        ) : selectedTest.aiModel && selectedTest.samples.length === 0 ? (
          <Text style={[Typography.bodyMd, { fontSize: 12, color: Colors.onSurfaceVariant, marginTop: Spacing.sm }]}>
            Upload a side-view .mp4/.mov video or open Camera for {selectedTest.label}.
          </Text>
        ) : (
          <Text style={[Typography.bodyMd, { fontSize: 12, color: Colors.onSurfaceVariant, marginTop: Spacing.sm }]}>
            Select a video file, record from your camera, or preview a Demo clip above before analyzing.
          </Text>
        )}

        {error ? (
          <Text style={styles.inlineAiError}>{error}</Text>
        ) : null}

        <TouchableOpacity
          style={[
            styles.inlineAnalyzeBtn,
            (!hasLoadedVideo || submitting || cameraActive) && { opacity: 0.7 }
          ]}
          disabled={submitting}
          activeOpacity={0.85}
          onPress={() => {
            if (cameraActive) {
              if (cameraRecording) stopWebcamRecording();
              else beginWebcamRecording();
              return;
            }
            if (recording) {
              onStopRecording();
              return;
            }
            void startAssessment();
          }}
        >
          <Icon
            name={
              submitting
                ? 'hourglass-top'
                : cameraRecording
                  ? 'stop'
                  : cameraActive
                    ? 'fiber-manual-record'
                    : hasLoadedVideo
                      ? 'play-arrow'
                      : 'upload-file'
            }
            size={18}
            color={Colors.onPrimary}
          />
          <Text style={styles.inlineAnalyzeBtnText}>
            {submitting
              ? (analysisPhaseLabel || 'RUNNING AI ANALYSIS...')
              : cameraRecording
                ? 'STOP CAMERA RECORDING'
                : cameraActive
                  ? 'START CAMERA RECORDING'
                  : !hasLoadedVideo && selectedTest.aiModel
                    ? 'SELECT VIDEO TO ANALYZE'
                    : selectedTest.aiModel
                      ? `ANALYZE ${selectedTest.label.toUpperCase()}`
                      : 'START ASSESSMENT'}
          </Text>
        </TouchableOpacity>
      </View>
      {!isLg ? (
        <View style={{ marginTop: Spacing.lg }}>
          {stepsList}
        </View>
      ) : null}
    </View>
  );

  const liveMetricRows = (() => {
    const isLowerBody = testType === 'sprint_100m' || testType === 'running_800m' || testType === 'sprint_acceleration';
    const primaryJointLabel = isLowerBody ? 'KNEE ANGLE' : 'ELBOW ANGLE';
    const primaryJointVal = isLowerBody ? liveTelemetry?.kneeAngle : liveTelemetry?.elbowAngle;
    const distVal = liveTelemetry?.distanceMeters;
    const confVal = liveTelemetry?.poseConfidencePct;

    return [
      {
        label: 'EST. DISTANCE',
        value: distVal != null ? `${distVal.toFixed(2)} m` : '--',
        color:
          distVal == null
            ? '#ffffff'
            : liveTelemetry?.distanceStatus === 'Good'
              ? Colors.tertiaryFixed
              : Colors.secondaryFixed
      },
      {
        label: primaryJointLabel,
        value: primaryJointVal != null ? `${primaryJointVal.toFixed(1)}°` : '--',
        color: Colors.secondaryFixed
      },
      {
        label: 'SPINE / LEAN',
        value: liveTelemetry?.spineAngle != null ? `${liveTelemetry.spineAngle.toFixed(1)}°` : '--',
        color: '#ffffff'
      },
      {
        label: 'POSE VISIBILITY',
        value: confVal && confVal > 0 ? `${Math.round(confVal)}%` : '--',
        color: confVal && confVal >= 70 ? Colors.tertiaryFixed : '#ffffff'
      }
    ];
  })();

  const biometricsCard = (
    <View style={[styles.biometricsCard, isLg && { flex: 1, justifyContent: 'space-between' }]}>
      <View style={styles.biometricWatermark}>
        <Icon name="analytics" size={96} color="rgba(255,255,255,0.2)" />
      </View>
      <Text style={styles.biometricsLabel}>LIVE BIOMETRICS</Text>
      {isMd ? (
        <View>
          {[0, 2].map(row => (
            <View
              key={row}
              style={{
                flexDirection: 'row',
                gap: Spacing.md,
                marginBottom: row === 0 ? Spacing.md : 0
              }}
            >
              {liveMetricRows.slice(row, row + 2).map(m => (
                <View key={m.label} style={{ flex: 1 }}>
                  <Text style={styles.metricLabel}>{m.label}</Text>
                  <Text style={[styles.metricValue, { color: m.color }]}>{m.value}</Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      ) : (
        <View style={styles.metricsGrid}>
          {liveMetricRows.map(m => (
            <View key={m.label}>
              <Text style={styles.metricLabel}>{m.label}</Text>
              <Text style={[styles.metricValue, { color: m.color }]}>{m.value}</Text>
            </View>
          ))}
        </View>
      )}
      <View style={styles.historicalDivider}>
        <TouchableOpacity
          style={[styles.historicalBtn, submitting && styles.disabled]}
          disabled={submitting}
          onPress={startAssessment}
        >
          <Text style={styles.historicalBtnText}>
            {submitting
              ? 'ANALYZING...'
              : cameraRecording
                ? 'STOP CAMERA RECORDING'
                : cameraActive
                  ? 'START CAMERA RECORDING'
                  : hasLoadedVideo
                    ? 'RUN AI ANALYSIS'
                    : 'SELECT VIDEO'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  const reliabilityPct = Math.round(liveTelemetry?.poseConfidencePct ?? 0);
  const reliabilityLabel =
    !cameraActive && !activePreviewUrl
      ? 'STANDBY'
      : reliabilityPct >= 80
        ? `EXCELLENT (${reliabilityPct}%)`
        : reliabilityPct >= 55
          ? `GOOD (${reliabilityPct}%)`
          : liveTelemetry?.poseDetected
            ? `LOW (${reliabilityPct}%)`
            : 'SEARCHING POSE';

  const reliabilityCard = (
    <View style={[styles.infoCard, isMd && { backgroundColor: Glass.backgroundColor, borderColor: Glass.borderColor }]}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: Spacing.sm }}>
        <Text style={styles.cardCapsLabel}>POSE TRACKING CONFIDENCE</Text>
        <Text style={styles.reliabilityValue}>{reliabilityLabel}</Text>
      </View>
      <View style={styles.reliabilityTrack}>
        <View style={[styles.reliabilityFill, { width: `${Math.min(100, Math.max(0, reliabilityPct))}%` }]} />
      </View>
      <Text style={styles.reliabilityNote}>
        Live MediaPipe landmark visibility and estimated monocular distance from the active video frame.
      </Text>
    </View>
  );

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: headerTop, paddingHorizontal: padH }]}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.md }}>
          <BrandLogo navigation={navigation} style={styles.brand} />
          <TouchableOpacity
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
            onPress={() => navigation.goBack()}
          >
            <Icon name="arrow-back-ios" size={13} color={Colors.onSurfaceVariant} />
            <Text style={styles.backLabel}>BACK TO ANALYTICS</Text>
          </TouchableOpacity>
        </View>
        <TouchableOpacity
          style={[styles.headerRecordBtn, submitting && styles.disabled]}
          activeOpacity={0.85}
          disabled={submitting}
          onPress={() => (recording ? onStopRecording() : startAssessment())}
        >
          <Text style={styles.headerRecordText}>
            {submitting
              ? 'ANALYZING AI...'
              : cameraRecording || recording
                ? 'STOP RECORDING'
                : cameraActive
                  ? 'START REC'
                  : selectedTest.aiModel && !hasLoadedVideo
                    ? 'SELECT VIDEO'
                    : selectedTest.aiModel
                      ? 'RUN AI ANALYSIS'
                      : 'START ASSESSMENT'}
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: isLg ? 0 : 96 }} showsVerticalScrollIndicator={false}>
      {error ? (
        <View style={[styles.errorBanner, { marginHorizontal: padH }]}>
          <Icon name="error-outline" size={18} color={Colors.onError} />
          <Text style={styles.errorBannerText}>{error}</Text>
          <TouchableOpacity onPress={() => setError(null)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Icon name="close" size={18} color={Colors.onError} />
          </TouchableOpacity>
        </View>
      ) : null}

      {info && !error && !offlineSaved ? (
        <View style={[styles.offlineHint, { marginHorizontal: padH }]}>
          <Icon name="wifi-off" size={14} color={Colors.onSurfaceVariant} />
          <Text style={styles.offlineHintText}>{info}</Text>
        </View>
      ) : null}

      <View
        style={[
          styles.body,
          { paddingHorizontal: padH },
          isMd && { alignSelf: 'center', width: '100%', maxWidth: CONTAINER_MAX, paddingBottom: Spacing.xl }
        ]}
      >
        {queueItems.length > 0 ? (
          <View style={styles.syncCard}>
            <View style={styles.syncHeader}>
              <Text style={styles.syncTitle}>{`PENDING SYNC (${pendingSyncCount})`}</Text>
              {failedCount > 0 ? (
                <TouchableOpacity
                  style={[styles.retrySyncBtn, retrying && styles.disabled]}
                  disabled={retrying}
                  onPress={onManualRetry}
                >
                  <Icon name="refresh" size={14} color={Colors.onSecondary} />
                  <Text style={styles.retrySyncText}>{retrying ? 'RETRYING...' : 'RETRY SYNC'}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
            <Text style={styles.syncSubtitle}>
              {isOnline ? 'Connected — syncing automatically' : 'Offline — assessments will sync when connected'}
            </Text>
            {queueItems.map(item => {
              const chip = syncChipFor(item.syncStatus);
              const message = syncMessageFor(item, isOnline);
              const isFailedRow = item.syncStatus === 'failed';
              return (
                <View key={item.localId} style={styles.syncRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.syncRowTitle}>
                      {[String(item.testType || '').replace(/_/g, ' '), item.sport].filter(Boolean).join(' • ')}
                    </Text>
                    <Text
                      style={isFailedRow ? styles.syncRowError : styles.syncRowMessage}
                      numberOfLines={2}
                    >
                      {message}
                    </Text>
                  </View>
                  <View style={[styles.statusChipSm, { backgroundColor: `${chip.color}22` }]}>
                    <Text style={[styles.statusChipSmText, { color: chip.color }]}>{chip.text}</Text>
                  </View>
                </View>
              );
            })}
          </View>
        ) : null}
        {isLg ? (
          <View style={{ flexDirection: 'row', gap: Spacing.gutter, alignItems: 'flex-start' }}>
            <View style={{ flex: 1.85, gap: Spacing.md }}>
              {offlineSaved ? offlineSavedCard : cameraCard}
              {validationGrid}
              <View style={{ flexDirection: 'row', gap: Spacing.md, alignItems: 'stretch' }}>
                <View style={{ flex: 1 }}>{biometricsCard}</View>
                <View style={{ flex: 1, gap: Spacing.md }}>
                  {reliabilityCard}
                  {stepsCard}
                </View>
              </View>
            </View>
            <View style={{ flex: 1.15 }}>
              {assessmentCard}
            </View>
          </View>
        ) : (
          <>
            {offlineSaved ? offlineSavedCard : cameraCard}
            {validationGrid}
            {assessmentCard}
            {biometricsCard}
            {reliabilityCard}
          </>
        )}
      </View>

      <AppFooter navigation={navigation} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },
  header: {
    paddingBottom: Spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(247,249,251,0.94)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(198,198,205,0.15)'
  },
  brand: { ...Typography.headlineMd, letterSpacing: -0.8, color: Colors.primary, lineHeight: 28 },
  backLabel: { ...Typography.labelCaps, fontSize: 11, letterSpacing: 1.4, color: Colors.onSurfaceVariant },
  headerRecordBtn: {
    backgroundColor: Colors.primary,
    borderRadius: 999,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.base
  },
  headerRecordText: { ...Typography.labelCaps, letterSpacing: 2.2, color: Colors.onPrimary },
  offlineHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    backgroundColor: Colors.surfaceContainerHigh,
    borderWidth: 1,
    borderColor: 'rgba(198,198,205,0.4)',
    borderRadius: 10,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    marginBottom: Spacing.md
  },
  offlineHintText: { ...Typography.bodyMd, fontSize: 13, color: Colors.onSurfaceVariant },
  offlineBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.primary,
    borderRadius: 6,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 3
  },
  offlineBadgeText: { ...Typography.labelCaps, fontSize: 9, color: Colors.onPrimary },
  savedCard: { alignItems: 'center', justifyContent: 'center', gap: Spacing.md, paddingVertical: Spacing.xl },
  syncCard: {
    backgroundColor: Glass.backgroundColor,
    borderWidth: 1,
    borderColor: Glass.borderColor,
    borderRadius: 16,
    padding: Spacing.md,
    marginBottom: Spacing.lg
  },
  syncHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  syncTitle: { ...Typography.headlineMd, fontSize: 16, color: Colors.onSurface },
  retrySyncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.secondary,
    borderRadius: 8,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    minHeight: 36
  },
  retrySyncText: { ...Typography.labelCaps, fontSize: 9, color: Colors.onSecondary },
  syncSubtitle: { ...Typography.bodyMd, fontSize: 12, color: Colors.onSurfaceVariant, marginBottom: Spacing.sm },
  syncRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: 'rgba(198,198,205,0.3)',
    paddingTop: Spacing.sm,
    marginTop: Spacing.xs
  },
  syncRowTitle: { ...Typography.bodyMd, fontWeight: '600', color: Colors.onSurface, flex: 1 },
  syncRowError: { ...Typography.bodyMd, fontSize: 11, color: Colors.error },
  syncRowMessage: { ...Typography.bodyMd, fontSize: 11, color: Colors.onSurfaceVariant },
  statusChipSm: { borderRadius: 999, paddingHorizontal: Spacing.sm, paddingVertical: 3 },
  statusChipSmText: { ...Typography.labelCaps, fontSize: 9 },
  savedTitle: { ...Typography.headlineMd, color: Colors.onSurface, textAlign: 'center' },
  savedBody: { ...Typography.bodyMd, color: Colors.onSurfaceVariant, textAlign: 'center', maxWidth: 420 },
  savedPill: {
    backgroundColor: Colors.secondaryContainer,
    borderRadius: 999,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs
  },
  savedPillText: { ...Typography.labelCaps, fontSize: 10, color: Colors.onSecondaryContainer },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
    backgroundColor: Colors.error,
    borderRadius: 8,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm
  },
  errorBannerText: { flex: 1, fontFamily: 'Inter_600SemiBold', fontSize: 13, color: Colors.onError },
  disabled: { opacity: 0.6 },
  body: {
    padding: Spacing.marginMobile,
    paddingBottom: Spacing.xl,
    gap: Spacing.md
  },
  cameraCard: {
    aspectRatio: 16 / 10,
    backgroundColor: '#000000',
    borderRadius: 12,
    overflow: 'hidden'
  },
  cameraImage: {
    ...StyleSheet.absoluteFillObject,
    opacity: 0.6
  },
  guideWrap: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  guideBox: {
    width: '33%',
    height: '75%',
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: 'rgba(172,237,255,0.4)',
    borderRadius: 12,
    alignItems: 'center',
    paddingTop: 32
  },
  guideBoxActive: { borderColor: Colors.secondaryFixed, borderStyle: 'solid' },
  alignPill: {
    backgroundColor: Colors.secondaryContainer,
    paddingHorizontal: Spacing.base,
    paddingVertical: Spacing.xs,
    borderRadius: 999
  },
  alignPillText: { ...Typography.labelCaps, fontSize: 10, letterSpacing: 1.8, color: Colors.onSecondaryContainer },
  statusColumn: {
    position: 'absolute',
    top: Spacing.md,
    left: Spacing.md,
    gap: Spacing.sm
  },
  glassBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Glass.backgroundColor,
    borderRadius: 8,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs
  },
  badgeText: { ...Typography.labelCaps, fontSize: 10, letterSpacing: 1.2, color: Colors.onSurface },
  pulseDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Colors.tertiaryFixedDim },
  timerBadge: {
    position: 'absolute',
    top: Spacing.md,
    right: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.error,
    borderRadius: 8,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs
  },
  timerText: { ...Typography.monoData, color: '#ffffff' },
  controlBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    padding: Spacing.md,
    backgroundColor: 'rgba(0,0,0,0.55)'
  },
  detectionLabel: {
    ...Typography.labelCaps,
    fontSize: 10,
    color: 'rgba(255,255,255,0.6)',
    marginBottom: Spacing.xs
  },
  detectionOk: { fontFamily: 'Inter_700Bold', fontSize: 12, fontWeight: '700', color: Colors.tertiaryFixed },
  detectionOff: { fontFamily: 'Inter_700Bold', fontSize: 12, fontWeight: '700', color: 'rgba(255,255,255,0.4)' },
  circleGlassBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Glass.backgroundColor,
    alignItems: 'center',
    justifyContent: 'center'
  },
  recordBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: '#ffffff',
    borderRadius: 999,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.base,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 14,
    elevation: 8
  },
  recordBtnStop: { backgroundColor: Colors.secondaryFixed },
  recordDot: { width: 16, height: 16, borderRadius: 8, backgroundColor: Colors.error },
  recordBtnText: { ...Typography.headlineMd, fontSize: 20, lineHeight: 26, color: '#000000' },
  fpsLabel: { ...Typography.labelCaps, fontSize: 10, color: 'rgba(255,255,255,0.6)', textAlign: 'right' },
  fpsValue: { ...Typography.headlineMd, color: '#ffffff', textAlign: 'right', fontSize: 20, lineHeight: 26 },
  validationCard: {
    flexGrow: 1,
    minWidth: '46%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm + 2,
    backgroundColor: Colors.surfaceContainerLowest,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(198,198,205,0.2)',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2
  },
  validationIconBox: {
    width: 42,
    height: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center'
  },
  validationLabel: { ...Typography.labelCaps, fontSize: 10, color: Colors.onSurfaceVariant },
  validationValue: { ...Typography.headlineMd, fontSize: 14, lineHeight: 19, color: Colors.primary, marginTop: 2 },
  infoCard: {
    backgroundColor: Colors.surfaceContainerLowest,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(198,198,205,0.2)',
    padding: Spacing.md
  },
  currentLabel: {
    ...Typography.labelCaps,
    letterSpacing: 3.2,
    color: Colors.onSurfaceVariant,
    marginBottom: Spacing.md
  },
  chip: {
    borderWidth: 1,
    borderColor: 'rgba(198,198,205,0.35)',
    borderRadius: 999,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    backgroundColor: Colors.surfaceContainerLowest
  },
  chipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  chipText: { ...Typography.labelCaps, fontSize: 11, letterSpacing: 1, color: Colors.onSurfaceVariant },
  chipTextActive: { color: Colors.onPrimary },
  sportChip: {
    borderWidth: 1,
    borderColor: 'rgba(198,198,205,0.35)',
    borderRadius: 999,
    paddingHorizontal: Spacing.base,
    paddingVertical: 6,
    backgroundColor: Colors.surfaceContainerLowest
  },
  aiSourceBox: {
    marginTop: Spacing.md,
    padding: Spacing.md,
    borderRadius: 12,
    backgroundColor: Colors.surfaceContainerHigh,
    borderWidth: 1,
    borderColor: 'rgba(198,198,205,0.35)'
  },
  enginePill: {
    borderRadius: 999,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 3
  },
  enginePillOnline: { backgroundColor: 'rgba(74,225,118,0.2)' },
  enginePillWarn: { backgroundColor: 'rgba(198,198,205,0.3)' },
  enginePillText: { ...Typography.labelCaps, fontSize: 9, letterSpacing: 1 },
  uploadVideoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.primary,
    borderRadius: 999,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs
  },
  uploadVideoBtnText: { ...Typography.labelCaps, fontSize: 10, color: Colors.onPrimary },
  selectedFileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    marginTop: Spacing.sm,
    paddingTop: Spacing.xs,
    borderTopWidth: 1,
    borderTopColor: 'rgba(198,198,205,0.3)'
  },
  selectedFileText: { flex: 1, ...Typography.bodyMd, fontSize: 12, color: Colors.onSurface },
  clearFileText: { ...Typography.labelCaps, fontSize: 10, color: Colors.error },
  inlineAiError: {
    marginTop: Spacing.sm,
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
    color: Colors.error
  },
  inlineAnalyzeBtn: {
    marginTop: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    backgroundColor: Colors.secondary,
    borderRadius: 10,
    paddingVertical: Spacing.sm + 2,
    paddingHorizontal: Spacing.md
  },
  inlineAnalyzeBtnText: {
    ...Typography.labelCaps,
    fontSize: 11,
    letterSpacing: 1.4,
    color: Colors.onSecondary
  },
  stepNumberCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center'
  },
  stepNumberText: { ...Typography.monoData, color: Colors.onPrimary },
  stepTitle: { ...Typography.headlineMd, fontSize: 16, lineHeight: 22, color: Colors.primary, marginBottom: Spacing.xs },
  stepBody: { ...Typography.bodyMd, fontSize: 14, color: Colors.onSurfaceVariant },
  biometricsCard: {
    backgroundColor: Colors.primary,
    borderRadius: 12,
    padding: Spacing.md,
    overflow: 'hidden'
  },
  biometricWatermark: { position: 'absolute', top: 0, right: 0, padding: Spacing.md, opacity: 0.5 },
  biometricsLabel: { ...Typography.labelCaps, letterSpacing: 3.2, color: Colors.onPrimaryContainer, marginBottom: Spacing.sm },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md
  },
  metricLabel: { ...Typography.labelCaps, fontSize: 9, color: Colors.onPrimaryContainer },
  metricValue: { ...Typography.headlineMd, fontSize: 19, lineHeight: 26, marginTop: 2 },
  historicalDivider: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.1)',
    marginTop: Spacing.md,
    paddingTop: Spacing.sm
  },
  historicalBtn: {
    width: '100%',
    paddingVertical: Spacing.sm + 2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center'
  },
  historicalBtnText: { ...Typography.labelCaps, letterSpacing: 2.2, color: '#ffffff' },
  cardCapsLabel: { ...Typography.labelCaps, fontSize: 11, color: Colors.onSurfaceVariant },
  reliabilityValue: { ...Typography.monoData, color: Colors.secondary, fontFamily: 'Inter_700Bold' },
  reliabilityTrack: {
    width: '100%',
    height: 8,
    borderRadius: 999,
    backgroundColor: Colors.surfaceContainer,
    overflow: 'hidden'
  },
  reliabilityFill: { height: '100%', backgroundColor: Colors.secondary, borderRadius: 999 },
  reliabilityNote: {
    ...Typography.bodyMd,
    fontSize: 12,
    fontStyle: 'italic',
    color: Colors.onSurfaceVariant,
    marginTop: Spacing.sm
  }
});
