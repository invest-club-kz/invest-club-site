
import { FeedbackLimiter } from "./FeedbackLimiter.js";

const MAX_MESSAGE_LENGTH = 10000;
const MAX_CONTACT_LENGTH = 254;
const MAX_REQUEST_SIZE = 50000;

function jsonResponse(data, status = 200, headers = {}) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      ...headers
    }
  });
}

// Создаём необратимый идентификатор на основе IP
async function getClientId(ip) {
  const bytes = new TextEncoder().encode(ip);

  const hash = await crypto.subtle.digest("SHA-256", bytes);

  return Array.from(new Uint8Array(hash))
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

export { FeedbackLimiter };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // API обратной связи
    if (url.pathname === "/api/feedback") {
      if (request.method !== "POST") {
        return jsonResponse(
          { success: false, message: "Method Not Allowed" },
          405,
          { Allow: "POST" }
        );
      }

      if (!env.GOOGLE_SCRIPT_URL || !env.FEEDBACK_SECRET) {
        return jsonResponse(
          { success: false, message: "Server configuration error" },
          500
        );
      }

      try {
        const contentLength = Number(
          request.headers.get("Content-Length") || 0
        );

        if (contentLength > MAX_REQUEST_SIZE) {
          return jsonResponse(
            { success: false, message: "Request is too large" },
            413
          );
        }

        const rawBody = await request.text();

        if (new TextEncoder().encode(rawBody).length > MAX_REQUEST_SIZE) {
          return jsonResponse(
            { success: false, message: "Request is too large" },
            413
          );
        }

        let data;

        try {
          data = JSON.parse(rawBody);
        } catch {
          return jsonResponse(
            { success: false, message: "Invalid request" },
            400
          );
        }

        const message = typeof data.message === "string"
          ? data.message.trim()
          : "";

        const contact = typeof data.contact === "string"
          ? data.contact.trim()
          : "";

        const website = typeof data.website === "string"
          ? data.website.trim()
          : "";

        if (!message) {
          return jsonResponse(
            { success: false, message: "Введите сообщение." },
            400
          );
        }

        if (message.length > MAX_MESSAGE_LENGTH) {
          return jsonResponse(
            { success: false, message: "Сообщение слишком длинное." },
            400
          );
        }

        if (contact.length > MAX_CONTACT_LENGTH) {
          return jsonResponse(
            { success: false, message: "Контакт слишком длинный." },
            400
          );
        }

        if (/[\r\n]/.test(contact)) {
          return jsonResponse(
            { success: false, message: "Некорректный контакт." },
            400
          );
        }

        // Проверка частоты обращений
        const ip = request.headers.get("CF-Connecting-IP");

        if (!ip) {
          return jsonResponse(
            { success: false, message: "Не удалось определить посетителя." },
            503
          );
        }

        const clientId = await getClientId(ip);

        const limiterId = env.FEEDBACK_LIMITER.idFromName(clientId);
        const limiter = env.FEEDBACK_LIMITER.get(limiterId);

        const limitResponse = await limiter.fetch(
          "https://limiter/check",
          { method: "POST" }
        );

        if (limitResponse.status === 429) {
          const limitResult = await limitResponse.json();

          return jsonResponse(
            {
              success: false,
              message: limitResult.message
            },
            429,
            {
              "Retry-After": limitResponse.headers.get("Retry-After") || "60"
            }
          );
        }

        if (!limitResponse.ok) {
          console.error("Rate limiter error:", limitResponse.status);

          return jsonResponse(
            { success: false, message: "Сервис временно недоступен." },
            503
          );
        }

        const limitResult = await limitResponse.json();

        if (!limitResult.allowed) {
          return jsonResponse(
            {
              success: false,
              message: limitResult.message
            },
            429,
            {
              "Retry-After": limitResponse.headers.get("Retry-After") || "60"
            }
          );
        }

        // Передаём данные в Google Apps Script
        const googleResponse = await fetch(env.GOOGLE_SCRIPT_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            secret: env.FEEDBACK_SECRET,
            message,
            contact,
            website
          }),
          redirect: "follow"
        });

        if (!googleResponse.ok) {
          console.error(
            "Google Apps Script HTTP error:",
            googleResponse.status
          );

          return jsonResponse(
            { success: false, message: "Не удалось отправить сообщение." },
            502
          );
        }

        const responseText = await googleResponse.text();

        let result;

        try {
          result = JSON.parse(responseText);
        } catch {
          console.error("Invalid response from Google Apps Script");

          return jsonResponse(
            { success: false, message: "Ошибка обработки ответа сервера." },
            502
          );
        }

        if (result.success === true) {
          return jsonResponse({ success: true });
        }

        console.error("Google Apps Script rejected the request");

        return jsonResponse(
          { success: false, message: "Не удалось сохранить сообщение." },
          502
        );

      } catch (error) {
        console.error("Feedback API error:", error);

        return jsonResponse(
          { success: false, message: "Временная ошибка сервера." },
          500
        );
      }
    }

    // Остальные запросы передаются статическому сайту
    return env.ASSETS.fetch(request);
  }
};
