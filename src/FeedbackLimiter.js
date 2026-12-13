
const MINUTE_LIMIT = 2;
const DAY_LIMIT = 15;
const MINUTE_WINDOW = 60 * 1000;

function getAlmatyDay() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Almaty",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());

  const values = Object.fromEntries(
    parts.map(part => [part.type, part.value])
  );

  return `${values.year}-${values.month}-${values.day}`;
}

function secondsUntilAlmatyMidnight(day, now) {
  const nextMidnight =
    new Date(`${day}T00:00:00+05:00`).getTime()
    + 24 * 60 * 60 * 1000;

  return Math.max(1, Math.ceil((nextMidnight - now) / 1000));
}

export class FeedbackLimiter {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    if (request.method !== "POST") {
      return Response.json(
        { success: false, message: "Method Not Allowed" },
        { status: 405 }
      );
    }

    const now = Date.now();
    const day = getAlmatyDay();

    try {
      const result = await this.ctx.storage.transaction(
        async transaction => {
          let data = await transaction.get("limits");

          if (!data) {
            data = {
              day,
              dailyCount: 0,
              minuteRequests: []
            };
          }

          // Сброс суточного счётчика
          if (data.day !== day) {
            data.day = day;
            data.dailyCount = 0;
            data.minuteRequests = [];
          }

          // Удаляем запросы старше 60 секунд
          data.minuteRequests = data.minuteRequests.filter(
            timestamp => now - timestamp < MINUTE_WINDOW
          );

          // Минутный лимит
          if (data.minuteRequests.length >= MINUTE_LIMIT) {
            const retryAfter = Math.max(
              1,
              Math.ceil(
                (data.minuteRequests[0] + MINUTE_WINDOW - now) / 1000
              )
            );

            await transaction.put("limits", data);

            return {
              allowed: false,
              message: "Слишком много обращений. Попробуйте позже.",
              retryAfter
            };
          }

          // Суточный лимит
          if (data.dailyCount >= DAY_LIMIT) {
            await transaction.put("limits", data);

            return {
              allowed: false,
              message: "Достигнут дневной лимит обращений. Попробуйте завтра.",
              retryAfter: secondsUntilAlmatyMidnight(day, now)
            };
          }

          // Резервируем обращение
          data.minuteRequests.push(now);
          data.dailyCount += 1;

          await transaction.put("limits", data);

          return {
            allowed: true,
            dailyRemaining: DAY_LIMIT - data.dailyCount,
            minuteRemaining: MINUTE_LIMIT - data.minuteRequests.length
          };
        }
      );

      if (!result.allowed) {
        return Response.json(
          {
            success: false,
            message: result.message
          },
          {
            status: 429,
            headers: {
              "Retry-After": String(result.retryAfter)
            }
          }
        );
      }

      return Response.json(result);

    } catch (error) {
      console.error("Feedback limiter storage error:", error);

      return Response.json(
        {
          success: false,
          message: "Ошибка проверки лимита."
        },
        { status: 500 }
      );
    }
  }
}
