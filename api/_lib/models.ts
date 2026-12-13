// The two open-source models behind meaning-based search. Both run inside our own Vercel function
// (no outside AI service sees the text) and are downloaded once per cold start into /tmp from
// Hugging Face, at a pinned revision so the files can't change under us.
//   - Embeddings: paraphrase-multilingual-MiniLM-L12-v2, 8-bit (Apache-2.0), 384 numbers per text.
//   - Reranker:   bge-reranker-base, 8-bit (MIT), scores how well a text answers the query.
// SEARCH_FAKE=1 swaps in a word-matching stand-in for tests and local runs.
import { fakeModels, type Models } from "./search.js";

type Transformers = typeof import("@huggingface/transformers");
type ModelSpec = { id: string; revision: string };

export const EMBED_MODEL = { id: "Xenova/paraphrase-multilingual-MiniLM-L12-v2", revision: "2c4055b12046f11709e9df2c122e59ffbdc2f900" };
export const RERANK_MODEL = { id: "Xenova/bge-reranker-base", revision: "280bcc27a84e0b898c251e06fddb25171bd9b101" };
const TAG = "mmlm12-q8@" + EMBED_MODEL.revision.slice(0, 7);

type Loaded = { tf: Transformers; tok: Awaited<ReturnType<Transformers["AutoTokenizer"]["from_pretrained"]>>; model: Awaited<ReturnType<Transformers["AutoModel"]["from_pretrained"]>> };
let tfP: Promise<Transformers> | null = null, embedP: Promise<Loaded> | null = null, rerankP: Promise<Loaded> | null = null;
function lib(): Promise<Transformers> {
  tfP ||= import("@huggingface/transformers").then((tf) => {
    tf.env.cacheDir = process.env.SEARCH_MODEL_DIR || "/tmp/hf-models";
    tf.env.allowLocalModels = false;
    return tf;
  });
  return tfP;
}
// Tokenizer and model are loaded directly (not through pipeline()) so every file, config included,
// comes from the pinned revision.
function load(spec: ModelSpec): Promise<Loaded> {
  return lib().then(async (tf) => {
    const opts = { revision: spec.revision };
    const config = await tf.AutoConfig.from_pretrained(spec.id, opts);
    const [tok, model] = await Promise.all([
      tf.AutoTokenizer.from_pretrained(spec.id, opts),
      (spec === EMBED_MODEL ? tf.AutoModel : tf.AutoModelForSequenceClassification).from_pretrained(spec.id, { ...opts, config, dtype: "q8", device: "cpu" }),
    ]);
    return { tf, tok, model };
  });
}
function embedder(): Promise<Loaded> {
  embedP ||= load(EMBED_MODEL).catch((e) => { embedP = null; throw e; });
  return embedP;
}
function reranker(): Promise<Loaded> {
  rerankP ||= load(RERANK_MODEL).catch((e) => { rerankP = null; throw e; });
  return rerankP;
}

const realModels: Models = {
  tag: TAG,
  async embed(texts) {
    const { tf, tok, model } = await embedder();
    const inputs = tok(texts, { padding: true, truncation: true, max_length: 128 });
    const { last_hidden_state } = await model(inputs);
    // Mean of the word vectors (ignoring padding), scaled to length 1: same as the model card.
    return tf.mean_pooling(last_hidden_state, inputs.attention_mask).normalize(2, -1).tolist();
  },
  async rerank(query, docs) {
    const { tok, model } = await reranker();
    const scores: number[] = [];
    for (let i = 0; i < docs.length; i += 20) {
      const part = docs.slice(i, i + 20);
      const inputs = tok(new Array(part.length).fill(query), { text_pair: part, padding: true, truncation: true, max_length: 256 });
      const { logits } = await model(inputs);
      scores.push(...Array.from(logits.data, Number));
    }
    return scores;
  },
  // Start loading both while the index is being brought up to date.
  warm() { embedder().catch(() => {}); reranker().catch(() => {}); },
};

export const models = (): Models => (process.env.SEARCH_FAKE === "1" ? fakeModels : realModels);
