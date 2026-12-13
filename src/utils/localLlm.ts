import { LocalLLMConfig } from '../types';

export const DEFAULT_LLM_CONFIG: LocalLLMConfig = {
  provider: 'ollama',
  endpoint: 'http://127.0.0.1:11434',
  model: 'qwen2.5:7b',
};

export async function listLocalModels(config: LocalLLMConfig): Promise<{ ok: boolean; models: string[]; error?: string }> {
  try {
    const base = config.endpoint.replace(/\/+$/, '');
    if (config.provider === 'ollama') {
      const res = await fetch(`${base}/api/tags`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const models = (json.models || []).map((m: { name: string }) => m.name);
      return { ok: true, models };
    } else {
      const res = await fetch(`${base}/models`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const models = (json.data || []).map((m: { id: string }) => m.id);
      return { ok: true, models };
    }
  } catch (err) {
    return {
      ok: false,
      models: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function runLocalLlm(
  config: LocalLLMConfig,
  systemPrompt: string,
  userPrompt: string,
  imageDataUrl?: string
): Promise<{ ok: boolean; text: string; error?: string }> {
  try {
    const base = config.endpoint.replace(/\/+$/, '');
    if (config.provider === 'ollama') {
      const msg: Record<string, unknown> = { role: 'user', content: userPrompt };
      if (imageDataUrl && imageDataUrl.includes(',')) {
        msg.images = [imageDataUrl.split(',')[1]];
      }
      const res = await fetch(`${base}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: config.model,
          stream: false,
          messages: [
            { role: 'system', content: systemPrompt },
            msg,
          ],
        }),
      });
      if (!res.ok) throw new Error(`Ollama HTTP ${res.status}: ${await res.text()}`);
      const json = await res.json();
      return { ok: true, text: json.message?.content || '' };
    } else {
      const content: unknown =
        imageDataUrl
          ? [
              { type: 'text', text: userPrompt },
              { type: 'image_url', image_url: { url: imageDataUrl } },
            ]
          : userPrompt;
      const res = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: config.model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content },
          ],
          temperature: 0.4,
        }),
      });
      if (!res.ok) throw new Error(`Local API HTTP ${res.status}: ${await res.text()}`);
      const json = await res.json();
      return { ok: true, text: json.choices?.[0]?.message?.content || '' };
    }
  } catch (err) {
    return {
      ok: false,
      text: '',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
