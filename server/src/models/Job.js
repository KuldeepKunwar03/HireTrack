import mongoose from 'mongoose';

// Stores job postings and the user responsible for each job.
const jobSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    department: { type: String, trim: true, default: '' },
    location: { type: String, trim: true, default: '' },
    description: { type: String, default: '' },
    status: { type: String, enum: ['open', 'closed'], default: 'open' },
    // The recruiter responsible for this job. Recruiters may only change their own jobs' candidates.
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, versionKey: false },
);

export const Job = mongoose.model('Job', jobSchema);
