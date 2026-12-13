const express = require('express');
const router = express.Router();
const {
  createAssessment,
  getAssessmentById,
  updateAssessmentStatus,
  saveAnalysisResult,
  markCompleted,
  markFailed,
  getAthleteAssessmentHistory,
  getAthleteLatestAssessment
} = require('../controllers/assessmentController');
const {
  getAiModels,
  streamSampleVideo,
  analyzeAssessment,
  analyzeLiveFrame
} = require('../controllers/aiAnalysisController');
const { protect } = require('../middlewares/authMiddleware');

// AI Model Registry, Sample Preview & Live Telemetry (Placed before :id wildcard)
router.get('/models', getAiModels);
router.get('/sample-video/:testType', streamSampleVideo);
router.post(
  '/live-frame',
  protect,
  express.raw({ type: ['image/*', 'application/octet-stream'], limit: '2mb' }),
  analyzeLiveFrame
);
router.get('/history', protect, getAthleteAssessmentHistory);
router.get('/latest', protect, getAthleteLatestAssessment);

// Assessment Lifecycle CRUD & Real AI Video Analysis
router.post('/', protect, createAssessment);
router.post(
  '/:id/analyze',
  protect,
  express.raw({ type: ['video/*', 'application/octet-stream'], limit: '150mb' }),
  analyzeAssessment
);
router.get('/:id', protect, getAssessmentById);
router.patch('/:id/status', protect, updateAssessmentStatus);
router.put('/:id/results', protect, saveAnalysisResult);
router.patch('/:id/complete', protect, markCompleted);
router.patch('/:id/fail', protect, markFailed);

module.exports = router;
