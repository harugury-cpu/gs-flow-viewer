# Project Flow Viewer Example

## 전체 구조

```mermaid
flowchart LR
  A[request-handler.js] --> B[order-service.js]
  B --> C[notification-worker.py]
```

## src/http/request-handler.js | 요청 수신

```mermaid
flowchart TD
  A[요청 수신] --> B{입력이 유효한가?}
  B -- 아니오 --> C[오류 응답]
  B -- 예 --> D[주문 처리 요청]
```

```steps
{
  "A": {
    "what": "HTTP 요청이 들어오면 본문을 JSON으로 읽습니다. 본문이 JSON이 아니면 이 단계에서 바로 400으로 끝납니다.",
    "records": [
      {
        "when": "시작",
        "text": "request received: <요청 ID>"
      }
    ],
    "code": [
      {
        "name": "handleRequest",
        "file": "request-handler.js"
      }
    ]
  },
  "B": {
    "what": "주문자·상품·수량 세 값이 모두 있어야 통과합니다. 수량은 1 이상의 정수만 받고, 0이나 소수는 오류로 봅니다.",
    "code": [
      {
        "name": "validateOrder",
        "file": "request-handler.js"
      }
    ]
  },
  "C": {
    "what": "빠진 항목 이름을 담아 400으로 응답합니다. 주문은 저장하지 않고 기록만 남깁니다.",
    "records": [
      {
        "when": "걸러짐",
        "text": "invalid order: missing <빠진 항목>"
      }
    ]
  },
  "D": {
    "what": "검증을 통과한 주문을 주문 처리로 넘기고, 클라이언트에는 접수 번호를 먼저 돌려줍니다."
  }
}
```

## src/services/order-service.js | 주문 처리

```mermaid
flowchart TD
  A[주문 처리 요청] --> B[주문 저장]
  B --> C[알림 작업 등록]
```

```steps
{
  "A": {
    "what": "요청 처리에서 넘어온 주문을 받습니다. 같은 접수 번호가 이미 저장돼 있으면 다시 저장하지 않습니다.",
    "code": [
      {
        "name": "processOrder",
        "file": "order-service.js"
      }
    ]
  },
  "B": {
    "what": "주문을 데이터베이스에 저장합니다. 저장이 실패하면 알림 작업을 만들지 않고 오류로 끝나, 클라이언트가 다시 요청해야 합니다.",
    "records": [
      {
        "when": "실패",
        "text": "order save failed: <접수 번호>"
      }
    ]
  },
  "C": {
    "what": "저장이 끝난 주문만 알림 작업으로 큐에 넣습니다. 알림은 이 서비스가 직접 보내지 않고 알림 작업자가 따로 처리합니다.",
    "code": [
      {
        "name": "enqueueNotification",
        "file": "order-service.js"
      }
    ]
  }
}
```

## workers/notification-worker.py | 알림 발송

```mermaid
flowchart TD
  A[알림 작업 수신] --> B{수신 대상이 있는가?}
  B -- 아니오 --> C[작업 종료]
  B -- 예 --> D[알림 발송]
```

```steps
{
  "A": {
    "what": "큐에서 알림 작업을 하나씩 꺼냅니다. 처리 중 작업자가 멈추면 같은 작업을 다른 작업자가 다시 꺼냅니다.",
    "code": [
      {
        "name": "run_worker",
        "file": "notification-worker.py"
      }
    ]
  },
  "B": {
    "what": "주문자의 연락처가 비어 있거나 수신 거부 상태면 대상이 없는 것으로 봅니다. 이 경우 오류가 아니라 정상 종료입니다."
  },
  "C": {
    "what": "보낼 사람이 없어 작업을 완료로 표시하고 끝냅니다. 다시 시도하지 않습니다.",
    "records": [
      {
        "when": "걸러짐",
        "text": "skip: no recipient for <접수 번호>"
      }
    ]
  },
  "D": {
    "what": "알림을 보냅니다. 전송이 실패하면 최대 3번까지 다시 시도하고, 그래도 안 되면 실패 작업으로 따로 모아 둡니다.",
    "records": [
      {
        "when": "성공",
        "text": "sent: <접수 번호>"
      },
      {
        "when": "실패",
        "text": "send failed after 3 retries: <접수 번호>"
      }
    ],
    "code": [
      {
        "name": "send_notification",
        "file": "notification-worker.py"
      }
    ]
  }
}
```
