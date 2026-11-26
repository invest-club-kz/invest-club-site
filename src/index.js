
export default {
  async fetch(request) {
    return new Response(
      `<!DOCTYPE html>
      <html lang="ru">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Invest Club KZ</title>
        <style>
          body {
            margin: 0;
            font-family: Arial, sans-serif;
            background: #0b1424;
            color: white;
            min-height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
            text-align: center;
          }
          h1 { font-size: 42px; }
          p { color: #aab7ca; font-size: 18px; }
        </style>
      </head>
      <body>
        <main>
          <h1>Invest Club KZ</h1>
          <p>Финансовая грамотность. Инвестиции. Аналитика.</p>
          <p>Сайт находится в разработке.</p>
        </main>
      </body>
      </html>`,
      {
        headers: {
          "Content-Type": "text/html; charset=UTF-8"
        }
      }
    );
  }
};
