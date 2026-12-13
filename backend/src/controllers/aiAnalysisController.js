const { Readable } = require('stream');
const mongoose = require('mongoose');
const Assessment = require('../models/Assessment');
const User = require('../models/User');
const Coach = require('../models/Coach');
const RedisService = require('../services/redisService');
const {
  AI_MODEL_CATALOG,
  AiServiceError,
  getAiServiceBaseUrl,
  getAiServiceHealth,
  analyzeVideoWithAiService,
  analyzeLiveFrameWithAiService,
} = require('../services/aiServiceClient');
const { ensureAiServiceReady, isManagedAiEnabled } = require('../services/aiServiceManager');

const checkAssessmentPermission = async (assessment, reqUser) => {
  const athleteIdStr = assessment.athleteId._id
    ? assessment.athleteId._id.toString()
    : assessment.athleteId.toString();

  if (athleteIdStr === reqUser.id) return true;
  if (['admin', 'scout'].includes(reqUser.role)) return true;

  if (reqUser.role === 'coach') {
    const coach = await Coach.findOne({ userId: reqUser.id });
    if (coach && coach.assignedAthletes.some((id) => id.toString() === athleteIdStr)) {
      return true;
    }
  }
  return false;
};

/**
 * @desc    List AI models and real-time readiness / sample availability
 * @route   GET /api/assessments/models
 * @access  Public
 */
exports.getAiModels = async (req, res) => {
  const health = await getAiServiceHealth();
  const models = health.models || AI_MODEL_CATALOG;
  res.status(200).json({
    success: true,
    aiServiceReachable: Boolean(health.reachable),
    status: health.status || (health.reachable ? 'ok' : 'offline'),
    models,
  });
};

/**
 * @desc    Stream built-in sample video for browser preview
 * @route   GET /api/assessments/sample-video/:testType
 * @access  Public
 */
exports.streamSampleVideo = async (req, res) => {
  try {
    if (isManagedAiEnabled()) {
      await ensureAiServiceReady(15000);
    }
    const baseUrl = getAiServiceBaseUrl();
    const { testType } = req.params;
    const variant = req.query.variant || 'default';
    const upstreamUrl = `${baseUrl}/sample-video/${encodeURIComponent(testType)}?variant=${encodeURIComponent(String(variant))}`;
    const headers = {};
    if (req.headers.range) headers.Range = req.headers.range;

    const upstream = await fetch(upstreamUrl, { headers });
    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => '');
      return res.status(upstream.status).send(errText || 'Sample video unavailable');
    }

    res.status(upstream.status);
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'content-disposition']) {
      const val = upstream.headers.get(h);
      if (val) res.setHeader(h, val);
    }
    if (!upstream.body) return res.end();
    Readable.fromWeb(upstream.body).pipe(res);
  } catch (err) {
    res.status(503).json({
      success: false,
      message: `Sample video stream unavailable: ${err.message}`,
    });
  }
};

/**
 * @desc    Analyze a single live video/webcam JPEG frame for real distance, lighting & pose telemetry
 * @route   POST /api/assessments/live-frame
 * @access  Private
 */
exports.analyzeLiveFrame = async (req, res) => {
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
    return res.status(400).json({
      success: false,
      message: 'Empty frame payload',
    });
  }
  const testType = req.headers['x-test-type'] || req.query.testType || 'pushup_track';
  const result = await analyzeLiveFrameWithAiService({
    imageBuffer: req.body,
    testType: String(testType),
  });
  if (!result) {
    return res.status(503).json({
      success: false,
      message: 'AI live frame analyzer unavailable',
    });
  }
  return res.status(200).json({
    success: true,
    data: result,
  });
};

/**
 * @desc    Run real AI biomechanics video analysis on an assessment and persist results
 * @route   POST /api/assessments/:id/analyze
 * @access  Private (Athlete Owner or Assigned Coach)
 */
exports.analyzeAssessment = async (req, res) => {
  const { id } = req.params;
  const query = mongoose.Types.ObjectId.isValid(id)
    ? { _id: id }
    : { assessmentCode: id };

  const assessment = await Assessment.findOne(query);
  if (!assessment) {
    return res.status(404).json({
      success: false,
      message: `Assessment '${id}' not found`,
    });
  }

  const authorized = await checkAssessmentPermission(assessment, req.user);
  if (!authorized) {
    return res.status(403).json({
      success: false,
      message: 'Forbidden. You are not authorized to analyze this assessment.',
    });
  }

  // Extract input payload from either raw binary upload or JSON body
  const isRawBuffer = Buffer.isBuffer(req.body);
  const jsonBody = !isRawBuffer && req.body && typeof req.body === 'object' ? req.body : {};

  const requestedTestType =
    req.headers['x-test-type'] ||
    req.query.testType ||
    jsonBody.testType ||
    assessment.testType;

  const rawFileName =
    req.headers['x-file-name'] ||
    req.query.fileName ||
    jsonBody.fileName ||
    'assessment.mp4';
  let fileName = String(rawFileName);
  try {
    fileName = decodeURIComponent(fileName);
  } catch {}

  const mimeType =
    req.headers['x-mime-type'] ||
    (isRawBuffer ? req.headers['content-type'] : null) ||
    jsonBody.mimeType ||
    'video/mp4';

  const useSample =
    String(req.query.useSample || jsonBody.useSample || '').toLowerCase() === 'true';
  const sampleVariant = String(req.query.sampleVariant || jsonBody.sampleVariant || 'default');

  const priorStatus = assessment.status;
  assessment.status = 'processing';
  assessment.processingStartedAt = assessment.processingStartedAt || new Date();
  await assessment.save();

  try {
    const aiResult = await analyzeVideoWithAiService({
      testType: requestedTestType,
      videoBuffer: isRawBuffer ? req.body : null,
      videoBase64: jsonBody.videoBase64 || null,
      fileName: String(fileName),
      mimeType: String(mimeType),
      useSample,
      sampleVariant,
    });

    // Previous completed assessment delta (optional)
    const prevCompleted = await Assessment.findOne({
      athleteId: assessment.athleteId,
      _id: { $ne: assessment._id },
      status: 'completed',
      overallScore: { $ne: null },
    })
      .sort({ completedAt: -1, createdAt: -1 })
      .select('overallScore');

    const prevDelta =
      prevCompleted && typeof prevCompleted.overallScore === 'number'
        ? Number((aiResult.overallScore - prevCompleted.overallScore).toFixed(1))
        : null;

    assessment.overallScore = aiResult.overallScore;
    if (!assessment.videoUrl) {
      assessment.videoUrl =
        aiResult.modelDetails?.video_analyzed ||
        aiResult.modelDetails?.source ||
        String(fileName);
    }
    if (typeof aiResult.speed === 'number') assessment.speed = aiResult.speed;
    if (typeof aiResult.power === 'number') assessment.power = aiResult.power;
    if (typeof aiResult.endurance === 'number') assessment.endurance = aiResult.endurance;
    if (prevDelta !== null) assessment.previousScoreComparison = prevDelta;
    if (aiResult.percentileRank) assessment.percentileRank = aiResult.percentileRank;

    if (aiResult.biometricsBreakdown) assessment.biometricsBreakdown = aiResult.biometricsBreakdown;
    if (aiResult.jointKinematics) assessment.jointKinematics = aiResult.jointKinematics;
    if (typeof aiResult.hasPostureWarning === 'boolean') {
      assessment.hasPostureWarning = aiResult.hasPostureWarning;
    }
    if (Array.isArray(aiResult.criticalWarnings)) {
      assessment.criticalWarnings = aiResult.criticalWarnings;
    }
    if (Array.isArray(aiResult.heatmapSpots)) {
      assessment.heatmapSpots = aiResult.heatmapSpots;
    }
    if (aiResult.injuryRiskClassification) {
      assessment.injuryRiskClassification = aiResult.injuryRiskClassification;
    }
    if (Array.isArray(aiResult.recommendations)) {
      assessment.recommendations = aiResult.recommendations;
    }
    if (aiResult.aiMetadata) assessment.aiMetadata = aiResult.aiMetadata;
    if (Array.isArray(aiResult.aiInsights)) assessment.aiInsights = aiResult.aiInsights;
    if (aiResult.environmentValidation) {
      assessment.environmentValidation = aiResult.environmentValidation;
    }
    assessment.errorDetails = undefined;
    assessment.status = 'completed';
    assessment.completedAt = new Date();

    const updatedAssessment = await assessment.save();

    // Update athlete profile aggregates from completed assessments
    const completedStats = await Assessment.find({
      athleteId: assessment.athleteId,
      status: 'completed',
      overallScore: { $ne: null },
    }).select('overallScore');

    const totalCount = completedStats.length;
    const avgScore =
      totalCount > 0
        ? Math.round(
            completedStats.reduce((sum, item) => sum + Number(item.overallScore || 0), 0) / totalCount
          )
        : aiResult.overallScore;

    const userUpdate = {
      overallPerformanceScore: avgScore,
      totalAssessmentsCount: totalCount,
      lastAssessmentDate: updatedAssessment.completedAt,
    };
    if (aiResult.injuryRiskClassification?.riskStatus) {
      userUpdate.currentInjuryRiskLevel = aiResult.injuryRiskClassification.riskStatus;
    }
    if (typeof aiResult.injuryRiskClassification?.riskPercentage === 'number') {
      userUpdate.currentInjuryRiskPercentage = aiResult.injuryRiskClassification.riskPercentage;
    }
    await User.findByIdAndUpdate(assessment.athleteId, { $set: userUpdate });

    await RedisService.invalidateAthleteCache(assessment.athleteId);

    const populated = await Assessment.findById(updatedAssessment._id).populate(
      'athleteId',
      'name phone sport primarySport avatar'
    );

    return res.status(200).json({
      success: true,
      message: 'AI biomechanics analysis completed and persisted.',
      data: populated || updatedAssessment,
      aiModelDetails: aiResult.modelDetails || null,
    });
  } catch (err) {
    const isAiErr = err instanceof AiServiceError;
    const status = isAiErr ? err.status : 500;
    const code = isAiErr ? err.code : 'AI_ANALYSIS_ERROR';

    if (status === 422) {
      const updatedErrDoc = await Assessment.findByIdAndUpdate(
        assessment._id,
        {
          $set: {
            status: 'failed',
            errorDetails: {
              code,
              message: err.message,
              failedStep: err.failedStep || 'pose_estimation_mediapipe',
              occurredAt: new Date(),
            },
          },
        },
        { new: true }
      );
      await RedisService.invalidateAthleteCache(assessment.athleteId);
      return res.status(status).json({
        success: false,
        code,
        message: err.message || 'Failed to execute AI analysis.',
        data: updatedErrDoc || assessment,
      });
    } else if (priorStatus && priorStatus !== 'processing') {
      await Assessment.findByIdAndUpdate(assessment._id, {
        $set: { status: priorStatus },
      }).catch(() => {});
    }

    return res.status(status).json({
      success: false,
      code,
      message: err.message || 'Failed to execute AI analysis.',
      data: assessment,
    });
  }
};
