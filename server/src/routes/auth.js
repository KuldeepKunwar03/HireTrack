import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';
import { requireAuth, signToken } from '../middleware/auth.js';
import { login } from '../validation/schemas.js';
import { unauthorized } from '../utils/httpError.js';

export const authRouter = Router();

authRouter.post('/login', async (req, res) => {
  const { email, password } = login.parse(req.body);
  const user = await User.findOne({ email });
  // Same message for unknown email and wrong password, so accounts can't be probed.
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw unauthorized('Wrong email or password');
  }
  res.json({ token: signToken(user), user });
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

export const usersRouter = Router();

// Names and roles only; used to pick a job owner.
usersRouter.get('/', requireAuth, async (req, res) => {
  const users = await User.find({}, 'name email role').sort({ name: 1 });
  res.json({ users });
});
