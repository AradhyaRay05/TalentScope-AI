const express = require('express');
const router = express.Router();
const { register, login, getProfile, googleAuth } = require('../controllers/authController');
const { protect } = require('../middlewares/authMiddleware');
const { validateRegister, validateLogin } = require('../middlewares/validationMiddleware');

router.post('/register', validateRegister, register);
router.post('/login', validateLogin, login);
router.post('/google', googleAuth);
router.get('/profile', protect, getProfile);

module.exports = router;
