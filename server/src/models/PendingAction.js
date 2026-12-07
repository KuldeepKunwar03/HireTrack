import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const ACTION_KINDS = ['stage_change', 'add_note'];
export const ACTION_STATUSES = ['pending', 'executing', 'approved', 'rejected', 'expired', 'failed'];

// Stores AI-proposed candidate changes until the requesting user approves or rejects them.
const pendingActionSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true }, // the only person who may approve it
    kind: { type: String, enum: ACTION_KINDS, required: true },
    candidate: { type: ObjectId, ref: 'Candidate', required: true },
    candidateName: String,
    args: { type: mongoose.Schema.Types.Mixed, required: true },
    summary: { type: String, required: true },
    snapshot: {
      updatedAt: Date,
      stage: String,
    },
    status: { type: String, enum: ACTION_STATUSES, default: 'pending' },
    expiresAt: { type: Date, required: true },
    decidedAt: Date,
    error: String,
  },
  { timestamps: true, versionKey: false },
);

pendingActionSchema.index({ user: 1, status: 1, createdAt: -1 });

export const PendingAction = mongoose.model('PendingAction', pendingActionSchema);
