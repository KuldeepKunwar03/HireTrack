import mongoose from 'mongoose';

// Order matters: this is the order the pipeline board shows columns in.
export const STAGES = ['applied', 'screening', 'interview', 'offer', 'hired', 'rejected'];
export const CLOSED_STAGES = ['hired', 'rejected'];
export const VIA = ['ui', 'agent', 'import', 'seed'];

const { ObjectId } = mongoose.Schema.Types;

const noteSchema = new mongoose.Schema(
  {
    text: { type: String, required: true, trim: true },
    author: { type: ObjectId, ref: 'User' },
    authorName: String,
    via: { type: String, enum: VIA, default: 'ui' },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

const stageEventSchema = new mongoose.Schema(
  {
    from: { type: String, enum: [...STAGES, null], default: null },
    to: { type: String, enum: STAGES, required: true },
    by: { type: ObjectId, ref: 'User' },
    byName: String,
    via: { type: String, enum: VIA, default: 'ui' },
    reason: String,
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);

// Stores candidate information and its hiring-pipeline history.
const candidateSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, lowercase: true, trim: true },
    phone: { type: String, trim: true },
    job: { type: ObjectId, ref: 'Job', required: true },
    stage: { type: String, enum: STAGES, default: 'applied' },

    // Availability: notice period in days, and the date they could start if offered today
    // (or an explicit date from the source data). Powers "who can join soon?".
    noticePeriodDays: { type: Number, min: 0 },
    availableFrom: Date,

    experienceYears: { type: Number, min: 0 },
    expectedSalary: { type: Number, min: 0 }, // INR per year
    currentCompany: { type: String, trim: true },
    location: { type: String, trim: true },
    skills: [{ type: String, trim: true }],
    source: { type: String, trim: true },

    notes: [noteSchema],
    stageHistory: [stageEventSchema],
  },
  { timestamps: true, versionKey: false },
);

// Email is optional, but when present it identifies the person (used for de-duplication).
candidateSchema.index(
  { email: 1 },
  { unique: true, partialFilterExpression: { email: { $type: 'string' } } },
);
candidateSchema.index({ job: 1, stage: 1 });
candidateSchema.index({ availableFrom: 1 });

export const Candidate = mongoose.model('Candidate', candidateSchema);
