/**
 * Dedicated CPU worker thread for sentence embeddings (ADR-018).
 * Keeps tokenization and ONNX runtime inference off Express's main event loop.
 */
import { parentPort, workerData } from "node:worker_threads";

type WorkerConfig = {
  model: string;
  dimensions: number;
  cacheDir?: string;
  allowRemoteModels: boolean;
};

type EmbedRequest = {
  id: number;
  type: "embed" | "warmup";
  texts?: string[];
};

type Extractor = (
  input: string | string[],
  options: { pooling: "mean"; normalize: true },
) => Promise<{ data: Float32Array | number[]; dims: number[] }>;

const config = workerData as WorkerConfig;
let extractorPromise: Promise<Extractor> | undefined;

const getExtractor = (): Promise<Extractor> => {
  if (!extractorPromise) {
    extractorPromise = (async () => {
      const { pipeline, env } = await import("@huggingface/transformers");
      if (config.cacheDir) env.cacheDir = config.cacheDir;
      env.allowRemoteModels = config.allowRemoteModels;
      const extractor = await pipeline("feature-extraction", config.model, { dtype: "q8" });
      return extractor as unknown as Extractor;
    })().catch((error: unknown) => {
      // Allow a subsequent request to retry loading (e.g. after transient download failure).
      extractorPromise = undefined;
      throw error;
    });
  }
  return extractorPromise;
};

if (!parentPort) {
  throw new Error("embeddingWorker must be run inside a Worker thread");
}

const port = parentPort;

const handleMessage = async (message: EmbedRequest): Promise<void> => {
  try {
    const extractor = await getExtractor();
    if (message.type === "warmup") {
      await extractor("warmup", { pooling: "mean", normalize: true });
      port.postMessage({ id: message.id, vectors: [] });
      return;
    }

    const texts = message.texts ?? [];
    if (texts.length === 0) {
      port.postMessage({ id: message.id, vectors: [] });
      return;
    }

    const output = await extractor(texts, { pooling: "mean", normalize: true });
    const dims = output.dims[output.dims.length - 1] ?? config.dimensions;
    if (dims !== config.dimensions) {
      throw new Error(`Model ${config.model} returned ${dims}-dim embeddings; expected ${config.dimensions}`);
    }

    const vectors: number[][] = [];
    for (let i = 0; i < texts.length; i += 1) {
      const start = i * dims;
      vectors.push(Array.from(output.data.slice(start, start + dims)));
    }
    port.postMessage({ id: message.id, vectors });
  } catch (error) {
    const err = error instanceof Error ? error.message : String(error);
    port.postMessage({ id: message.id, error: err });
  }
};

port.on("message", (message: EmbedRequest) => {
  void handleMessage(message);
});
