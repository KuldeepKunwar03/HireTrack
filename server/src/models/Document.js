import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

// An uploaded policy document. Its text lives in DocChunk, one row per searchable passage.
const documentSchema = new mongoose.Schema(
  {
    filename: { type: String, required: true },
    mimeType: String,
    size: Number,
    charCount: Number,
    chunkCount: Number,
    uploadedBy: { type: ObjectId, ref: 'User' },
    uploadedByName: String,
  },
  { timestamps: true, versionKey: false },
);

export const Document = mongoose.model('Document', documentSchema);

// Stores searchable document passages and their embeddings.
const docChunkSchema = new mongoose.Schema(
  {
    document: { type: ObjectId, ref: 'Document', required: true },
    index: { type: Number, required: true }, // position in the document, used in citations
    heading: String, // nearest section heading, shown with the citation
    text: { type: String, required: true },
    embedding: { type: [Number], required: true }, // normalised vector from the local embedding model
  },
  { versionKey: false },
);

docChunkSchema.index({ document: 1, index: 1 }, { unique: true });

export const DocChunk = mongoose.model('DocChunk', docChunkSchema);
