/**
 * End-to-End Integration Test:
 * Mobile API Client Pattern -> Node.js Express Backend -> FastAPI Python AI Service -> MongoDB
 *
 * Uses ephemeral ports (0 / 18099) + MongoMemoryServer + Redis mock so it never
 * conflicts with developer servers on ports 5000 / 8000 / 8081.
 */

const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const express = require('express');
const { MongoMemoryServer } = require('mongodb-memory-server');
const jwt = require('jsonwebtoken');

const { connectDB, disconnectDB } = require('./db');
const { setRedisClient } = require('./redis');
const User = require('../models/User');
const Assessment = require('../models/Assessment');
const assessmentRoutes = require('../routes/assessmentRoutes');

const AI_PORT = 18099;
const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');
const AI_SERVICE_DIR = path.join(PROJECT_ROOT, 'ai-service');
const SAMPLE_WORKOUT_MP4 = path.join(
  PROJECT_ROOT,
  'models',
  'Pushup Track',
  'TalentScope-AI-pushup_track',
  'data',
  'videos',
  'workout.mp4'
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const waitForHealth = async (url, timeoutMs = 45000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch {}
    await sleep(500);
  }
  throw new Error(`Timed out waiting for AI service at ${url}`);
};

const run = async () => {
  let mongod;
  let server;
  let aiProc;

  console.log('\n==============================================================');
  console.log('   TalentScope End-to-End 4-Model AI Pipeline Integration');
  console.log('==============================================================');

  try {
    // 1. Start FastAPI AI Service on ephemeral port 18099
    console.log(`[Setup 1/3] Starting Python FastAPI AI Service on port ${AI_PORT}...`);
    aiProc = spawn(
      'python',
      ['-m', 'uvicorn', 'app:app', '--host', '127.0.0.1', '--port', String(AI_PORT)],
      {
        cwd: AI_SERVICE_DIR,
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    let aiStderr = '';
    aiProc.stderr.on('data', (d) => {
      aiStderr += d.toString();
    });

    const health = await waitForHealth(`http://127.0.0.1:${AI_PORT}/health`, 60000);
    if (health.status !== 'ok') {
      throw new Error(`AI service not healthy: ${JSON.stringify(health)}\n${aiStderr}`);
    }
    console.log('✅ FastAPI AI Service healthy. Models ready:', Object.keys(health.models).join(', '));

    process.env.AI_SERVICE_URL = `http://127.0.0.1:${AI_PORT}`;
    process.env.JWT_SECRET = 'integration_test_secret_key';

    // 2. Start MongoMemoryServer + Express Assessment Router
    console.log('[Setup 2/3] Starting ephemeral MongoMemoryServer + Express API...');
    mongod = await MongoMemoryServer.create();
    process.env.MONGO_URI = mongod.getUri();
    const dbConn = await connectDB(1, 500);
    if (!dbConn) throw new Error('Failed to connect Mongoose to MongoMemoryServer');
    const RedisMock = require('ioredis-mock');
    setRedisClient(new RedisMock());

    const app = express();
    app.use(express.json({ limit: '150mb' }));
    app.use('/api/assessments', assessmentRoutes);

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    console.log(`✅ Express test server listening at ${baseUrl}`);

    // 3. Seed Athlete
    const athlete = await User.create({
      name: 'Aradhya Athlete Test',
      phone: '+919800000111',
      password: 'Password123',
      role: 'athlete',
      primarySport: 'Athletics',
    });
    const token = jwt.sign({ id: athlete._id, role: 'athlete' }, process.env.JWT_SECRET);

    // Check /api/assessments/models
    const modelsRes = await fetch(`${baseUrl}/api/assessments/models`);
    const modelsJson = await modelsRes.json();
    if (!modelsJson.aiServiceReachable) {
      throw new Error(`/api/assessments/models did not report aiServiceReachable=true: ${JSON.stringify(modelsJson)}`);
    }
    console.log('✅ GET /api/assessments/models verified.');

    // Helper for JSON requests
    const jsonApi = async (endpoint, method, body) => {
      const res = await fetch(`${baseUrl}${endpoint}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await res.json();
      return { status: res.status, json };
    };

    // MODEL 1: Pushup Track (Sample Video)
    console.log('\n[Test 1/4] Testing pushup_track via Node -> FastAPI -> MongoDB...');
    const c1 = await jsonApi('/api/assessments', 'POST', {
      sport: 'Strength & Conditioning',
      testType: 'pushup_track',
    });
    if (c1.status !== 201) throw new Error(`Create pushup_track failed: ${JSON.stringify(c1)}`);
    const a1 = await jsonApi(`/api/assessments/${c1.json.data._id}/analyze`, 'POST', {
      testType: 'pushup_track',
      useSample: true,
    });
    if (a1.status !== 200 || a1.json.data.status !== 'completed') {
      throw new Error(`Analyze pushup_track failed: ${JSON.stringify(a1)}`);
    }
    console.log(
      `✅ pushup_track completed: Score=${a1.json.data.overallScore}/100, Risk=${a1.json.data.injuryRiskClassification.riskStatus}, Spots=${a1.json.data.heatmapSpots.length}`
    );

    // MODEL 2: Sprint 100m (Elite Sample Video)
    console.log('\n[Test 2/4] Testing sprint_100m via Node -> FastAPI -> MongoDB...');
    const c2 = await jsonApi('/api/assessments', 'POST', {
      sport: 'Athletics',
      testType: 'sprint_100m',
    });
    const a2 = await jsonApi(`/api/assessments/${c2.json.data._id}/analyze`, 'POST', {
      testType: 'sprint_100m',
      useSample: true,
      sampleVariant: 'elite',
    });
    if (a2.status !== 200 || a2.json.data.status !== 'completed') {
      throw new Error(`Analyze sprint_100m failed: ${JSON.stringify(a2)}`);
    }
    console.log(
      `✅ sprint_100m completed: Score=${a2.json.data.overallScore}/100, Speed=${a2.json.data.speed} m/s, Validity=${a2.json.aiModelDetails?.validity_flag}`
    );

    // MODEL 3: Running 800m (Raw Binary Upload matching Web/Mobile Binary Stream)
    console.log('\n[Test 3/4] Testing running_800m (raw binary upload) via Node -> FastAPI -> MongoDB...');
    const videoBuf = fs.readFileSync(SAMPLE_WORKOUT_MP4);
    const c3 = await jsonApi('/api/assessments', 'POST', {
      sport: 'Athletics',
      testType: 'running_800m',
    });
    const binRes = await fetch(`${baseUrl}/api/assessments/${c3.json.data._id}/analyze`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'video/mp4',
        'X-File-Name': encodeURIComponent('runner test clip.mp4'),
        'X-Test-Type': 'running_800m',
      },
      body: videoBuf,
    });
    const binJson = await binRes.json();
    if (binRes.status !== 200 || binJson.data?.status !== 'completed') {
      throw new Error(`Analyze running_800m failed: ${JSON.stringify(binJson)}`);
    }
    console.log(
      `✅ running_800m completed: Score=${binJson.data.overallScore}/100, Risk=${binJson.data.injuryRiskClassification.riskStatus}`
    );

    // MODEL 4: Shotput (Base64 JSON Upload)
    console.log('\n[Test 4/4] Testing shotput (base64 upload) via Node -> FastAPI -> MongoDB...');
    const c4 = await jsonApi('/api/assessments', 'POST', {
      sport: 'Athletics',
      testType: 'shotput',
    });
    const a4 = await jsonApi(`/api/assessments/${c4.json.data._id}/analyze`, 'POST', {
      testType: 'shotput',
      fileName: 'shotput_test.mp4',
      mimeType: 'video/mp4',
      videoBase64: videoBuf.toString('base64'),
    });
    if (a4.status !== 200 || a4.json.data.status !== 'completed') {
      throw new Error(`Analyze shotput failed: ${JSON.stringify(a4)}`);
    }
    console.log(
      `✅ shotput completed: Score=${a4.json.data.overallScore}/100, Power=${a4.json.data.power} kW/kg, Risk=${a4.json.data.injuryRiskClassification.riskStatus}`
    );

    // Verify User profile aggregated all 4 completed assessments cleanly
    const updatedUser = await User.findById(athlete._id);
    if (updatedUser.totalAssessmentsCount !== 4) {
      throw new Error(`Expected totalAssessmentsCount=4, got ${updatedUser.totalAssessmentsCount}`);
    }
    console.log(
      `\n✅ Athlete Profile Aggregated All 4 Models: totalAssessments=${updatedUser.totalAssessmentsCount}, overallScore=${updatedUser.overallPerformanceScore}`
    );

    // Verify GET /api/assessments/history returns all 4 completed assessments
    const histRes = await jsonApi('/api/assessments/history', 'GET');
    if (histRes.status !== 200 || histRes.json.count !== 4) {
      throw new Error(`Expected 4 assessments in history, got ${JSON.stringify(histRes)}`);
    }
    console.log('✅ History verified with all 4 model assessments persisted in MongoDB.');
    console.log('\n🎉 END-TO-END 4-MODEL AI INTEGRATION PASSED 100%!\n');
  } finally {
    if (server) server.close();
    await disconnectDB().catch(() => {});
    if (mongod) await mongod.stop().catch(() => {});
    if (aiProc && aiProc.pid) {
      try {
        require('child_process').execSync(`taskkill /pid ${aiProc.pid} /T /F`, { stdio: 'ignore' });
      } catch {}
    }
  }
};

run().catch((err) => {
  console.error('❌ E2E AI Integration Failed:', err);
  process.exit(1);
});
