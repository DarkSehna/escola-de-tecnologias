/**
 * ============================================================================
 * CLOUDFLARE WORKER — PROXY SEGURO DO ASSISTENTE VIRTUAL IA (GEMINI)
 * Endpoint: https://assistente-virtual-laboratorio-tecnologias.gabrielsehna.workers.dev/
 * Escola de Tecnologias
 * ============================================================================
 */

// 1. Domínios autorizados (Produção GitHub Pages + qualquer porta localhost/127.0.0.1)
const ALLOWED_ORIGINS = new Set([
  "https://darksehna.github.io"
]);

function isAllowedOrigin(origin) {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

// 2. Modelos oficiais permitidos
const ALLOWED_MODELS = new Set([
  "gemini-3.8-flash",
  "gemini-4-hydrogen",
  "gemini-4-argon",
  "gemini-3.5-flash-lite",
  "gemini-2.5-flash-lite"
]);

// Modelo padrão de segurança caso não venha configurado
const FALLBACK_MODEL = "gemini-3.8-flash";

// Limite de payload: 2 MB (suporta manuais de contexto completos + histórico)
const MAX_PAYLOAD_BYTES = 2 * 1024 * 1024;

function getCorsHeaders(origin) {
  const allowed = isAllowedOrigin(origin);
  return {
    "Access-Control-Allow-Origin": allowed ? origin : "null",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8"
  };
}

function jsonResponse(body, status = 200, origin = "") {
  return new Response(JSON.stringify(body), {
    status,
    headers: getCorsHeaders(origin)
  });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";

    // 1. Tratamento de CORS Preflight
    if (request.method === "OPTIONS") {
      if (!isAllowedOrigin(origin)) {
        return new Response(null, { status: 403 });
      }
      return new Response(null, { status: 204, headers: getCorsHeaders(origin) });
    }

    // 2. Healthcheck informativo (GET)
    if (request.method === "GET") {
      const defaultModel = (env?.DEFAULT_MODEL && ALLOWED_MODELS.has(env.DEFAULT_MODEL.trim()))
        ? env.DEFAULT_MODEL.trim()
        : FALLBACK_MODEL;

      return jsonResponse({
        status: "online",
        service: "Assistente Virtual IA - Escola de Tecnologias",
        defaultModel,
        fallbackModel: FALLBACK_MODEL,
        allowedModels: Array.from(ALLOWED_MODELS),
        maxPayloadBytes: MAX_PAYLOAD_BYTES
      }, 200, origin);
    }

    // 3. Validação da Origem para requisições POST
    if (origin && !isAllowedOrigin(origin)) {
      return jsonResponse({
        error: {
          code: 403,
          type: "CORS_FORBIDDEN",
          message: "Acesso não autorizado por política de CORS."
        }
      }, 403, origin);
    }

    // 4. Apenas POST é aceito para inferência
    if (request.method !== "POST") {
      return jsonResponse({
        error: {
          code: 405,
          type: "METHOD_NOT_ALLOWED",
          message: "Método não permitido. Utilize POST."
        }
      }, 405, origin);
    }

    // 5. Validação da chave no ambiente
    const apiKey = (env?.GEMINI_API_KEY || env?.GOOGLE_API_KEY || "")
      .trim()
      .replace(/^["']|["']$/g, "");

    if (!apiKey) {
      return jsonResponse({
        error: {
          code: 503,
          type: "MISSING_API_KEY",
          message: "Chave GEMINI_API_KEY não configurada nas variáveis de ambiente do Worker."
        }
      }, 503, origin);
    }

    // 6. Proteção contra Payload Excessivo (2 MB)
    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > MAX_PAYLOAD_BYTES) {
      return jsonResponse({
        error: {
          code: 413,
          type: "PAYLOAD_TOO_LARGE",
          message: "O tamanho da requisição excede o limite máximo de 2 MB."
        }
      }, 413, origin);
    }

    let body;
    try {
      const rawText = await request.text();
      if (new TextEncoder().encode(rawText).byteLength > MAX_PAYLOAD_BYTES) {
        return jsonResponse({
          error: {
            code: 413,
            type: "PAYLOAD_TOO_LARGE",
            message: "O tamanho da requisição excede o limite máximo de 2 MB."
          }
        }, 413, origin);
      }
      body = JSON.parse(rawText);
    } catch {
      return jsonResponse({
        error: {
          code: 400,
          type: "INVALID_JSON",
          message: "Corpo da requisição JSON inválido."
        }
      }, 400, origin);
    }

    if (!body.contents || !Array.isArray(body.contents)) {
      return jsonResponse({
        error: {
          code: 400,
          type: "INVALID_PAYLOAD",
          message: "Payload inválido. Campo 'contents' ausente ou malformatado."
        }
      }, 400, origin);
    }

    // 7. Seleção e validação do modelo permitido
    const configuredDefault = (env?.DEFAULT_MODEL && ALLOWED_MODELS.has(env.DEFAULT_MODEL.trim()))
      ? env.DEFAULT_MODEL.trim()
      : FALLBACK_MODEL;

    const requestedModel = typeof body.model === "string" ? body.model.trim() : "";
    const selectedModel = ALLOWED_MODELS.has(requestedModel)
      ? requestedModel
      : configuredDefault;

    // 8. Montagem do payload limpo para a API Google Gemini
    const geminiPayload = {
      contents: body.contents
    };

    if (body.system_instruction) {
      geminiPayload.system_instruction = body.system_instruction;
    } else if (body.systemInstruction) {
      geminiPayload.system_instruction = body.systemInstruction;
    }

    if (body.generationConfig) {
      geminiPayload.generationConfig = body.generationConfig;
    }

    if (body.safetySettings) {
      geminiPayload.safetySettings = body.safetySettings;
    }

    // 9. Chamada Segura: Chave enviada via Header (x-goog-api-key), NUNCA na URL
    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(selectedModel)}:generateContent`;

    try {
      const googleResponse = await fetch(geminiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify(geminiPayload)
      });

      const responseData = await googleResponse.json().catch(() => ({}));

      // 10. Tratamento padronizado para Erro de Cota / Rate Limit (HTTP 429)
      if (
        googleResponse.status === 429 ||
        responseData?.error?.code === 429 ||
        responseData?.error?.status === "RESOURCE_EXHAUSTED"
      ) {
        return jsonResponse({
          error: {
            code: 429,
            type: "QUOTA_EXCEEDED",
            message: "A cota de uso da IA foi temporariamente atingida. Por favor, aguarde alguns instantes antes de enviar uma nova pergunta."
          }
        }, 429, origin);
      }

      if (!googleResponse.ok) {
        return jsonResponse({
          error: {
            code: googleResponse.status,
            type: responseData?.error?.status || "UPSTREAM_ERROR",
            message: responseData?.error?.message || `Erro ao consultar a API do Gemini (HTTP ${googleResponse.status}).`
          }
        }, googleResponse.status >= 500 ? 502 : googleResponse.status, origin);
      }

      return jsonResponse(responseData, 200, origin);
    } catch (err) {
      return jsonResponse({
        error: {
          code: 502,
          type: "NETWORK_ERROR",
          message: `Falha de comunicação com a API do Google Gemini: ${err.message || "Erro desconhecido"}`
        }
      }, 502, origin);
    }
  }
};
