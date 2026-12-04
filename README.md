# A2UI React Native

Ứng dụng **React Native Expo SDK 58** + **TypeScript** (`react 19.3.0`, `react-native 0.88.1`), tách độc lập khỏi runtime môi trường (`..\env\`).

## Chạy bằng môi trường cô lập (`..\env\`)

```powershell
. d:\lab\a2ui\env\scripts\env.ps1
cd d:\lab\a2ui\react-native
npx expo start --port $env:METRO_PORT
```

## Tính năng hiện có
- Nút **"Mở phiên chat"** tạo ngay phiên chat mới trên PostgreSQL qua `POST /api/chat-sessions` (có chống bấm đúp, `Idempotency-Key`, xem lịch sử và đóng phiên).
- Gửi và xem tin nhắn trong phiên qua REST (`/api/chat-sessions/{sessionId}/messages`).

## Kiểm tra TypeScript, ESLint & Jest

```powershell
. d:\lab\a2ui\env\scripts\env.ps1
cd d:\lab\a2ui\react-native
npm run typecheck
npm run lint
npm test
```
