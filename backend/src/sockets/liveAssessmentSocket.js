const { analyzeKeypointsWithAiService } = require('../services/aiServiceClient');

const toPoint = (lm) => {
  if (!lm) return null;
  if (Array.isArray(lm) && lm.length >= 2) return [Number(lm[0]), Number(lm[1])];
  if (typeof lm.x === 'number' && typeof lm.y === 'number') return [lm.x, lm.y];
  return null;
};

const calcAngleDeg = (a, b, c) => {
  if (!a || !b || !c) return null;
  const bax = a[0] - b[0];
  const bay = a[1] - b[1];
  const bcx = c[0] - b[0];
  const bcy = c[1] - b[1];
  const magA = Math.hypot(bax, bay);
  const magC = Math.hypot(bcx, bcy);
  if (magA < 1e-6 || magC < 1e-6) return null;
  const cos = Math.min(1, Math.max(-1, (bax * bcx + bay * bcy) / (magA * magC)));
  return Number(((Math.acos(cos) * 180) / Math.PI).toFixed(1));
};

const computeLocalFeedback = (data = {}) => {
  const landmarks = data.landmarks || {};
  const side = toPoint(landmarks.right_hip) ? 'right' : 'left';
  const shoulder = toPoint(landmarks[`${side}_shoulder`]);
  const elbow = toPoint(landmarks[`${side}_elbow`]);
  const wrist = toPoint(landmarks[`${side}_wrist`]);
  const hip = toPoint(landmarks[`${side}_hip`]);
  const knee = toPoint(landmarks[`${side}_knee`]);
  const ankle = toPoint(landmarks[`${side}_ankle`]);

  const kneeFlexion =
    typeof data.kneeAngle === 'number'
      ? data.kneeAngle
      : calcAngleDeg(hip, knee, ankle);
  const elbowAngle =
    typeof data.elbowAngle === 'number'
      ? data.elbowAngle
      : calcAngleDeg(shoulder, elbow, wrist);

  let spineAngle = typeof data.spineAngle === 'number' ? data.spineAngle : null;
  if (spineAngle === null && shoulder && hip) {
    const dx = Math.abs(shoulder[0] - hip[0]);
    const dy = Math.abs(hip[1] - shoulder[1]) + 1e-6;
    spineAngle = Number(((Math.atan2(dx, dy) * 180) / Math.PI).toFixed(1));
  }

  const visValues = Object.values(landmarks)
    .map((lm) => (lm && typeof lm.visibility === 'number' ? lm.visibility : null))
    .filter((v) => v !== null);
  const poseAccuracy =
    visValues.length > 0
      ? Math.round((visValues.reduce((s, v) => s + v, 0) / visValues.length) * 100)
      : kneeFlexion !== null || spineAngle !== null
        ? 92
        : 0;

  const warning =
    (spineAngle !== null && spineAngle > 25) ||
    (elbow && shoulder && String(data.testType || '').includes('shotput') && elbow[1] > shoulder[1] + 0.05) ||
    false;

  return {
    timestamp: Date.now(),
    poseAccuracy,
    kneeValgusWarning: Boolean(warning),
    postureWarning: Boolean(warning),
    feedback: warning ? 'Posture Alignment Warning Detected' : 'Posture Aligned',
    jointAngles: {
      kneeFlexion,
      spineAngle,
      elbowAngle,
    },
  };
};

module.exports = (io) => {
  io.on('connection', (socket) => {
    console.log(`[Socket Connected]: ${socket.id}`);

    socket.on('join_session', (sessionId) => {
      socket.join(sessionId);
      console.log(`Socket ${socket.id} joined session ${sessionId}`);
    });

    socket.on('stream_frame_keypoints', async (data = {}) => {
      const localResult = computeLocalFeedback(data);

      // Optional FastAPI micro-check when landmark coordinates are streamed
      if (data && data.landmarks && Object.keys(data.landmarks).length > 0 && data.useAiService) {
        const aiEval = await analyzeKeypointsWithAiService(data);
        if (aiEval) {
          socket.emit('live_feedback', {
            ...localResult,
            kneeValgusWarning: Boolean(aiEval.postureWarning),
            postureWarning: Boolean(aiEval.postureWarning),
            feedback: aiEval.feedback || localResult.feedback,
            color: aiEval.color || '#4ade80',
            jointAngles: {
              kneeFlexion: aiEval.kneeAngle ?? localResult.jointAngles.kneeFlexion,
              spineAngle: aiEval.spineAngle ?? localResult.jointAngles.spineAngle,
              elbowAngle: aiEval.elbowAngle ?? localResult.jointAngles.elbowAngle,
            },
          });
          return;
        }
      }

      socket.emit('live_feedback', localResult);
    });

    socket.on('disconnect', () => {
      console.log(`[Socket Disconnected]: ${socket.id}`);
    });
  });
};
