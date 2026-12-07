import mongoose from 'mongoose';

export const ROLES = ['admin', 'recruiter', 'viewer'];

// Stores user credentials and roles for authentication and access control.
const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ROLES, required: true },
  },
  { timestamps: true, versionKey: false },
);

// Never send password hashes to the client.
userSchema.set('toJSON', {
  transform(doc, ret) {
    delete ret.passwordHash;
    return ret;
  },
});

export const User = mongoose.model('User', userSchema);
