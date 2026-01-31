# Документация API

Базовый URL: `/api/public`
Формат ответов: JSON.

## Формат ответов

### Успешный ответ (2xx)
```typescript
interface SuccessResponse<T> {
  success: true;
  message: string;
  data: T | null;
}
```

### Ответ с ошибкой (4xx, 5xx)
```typescript
interface ErrorResponse {
  success: false;
  error: string;   // Краткое описание ошибки
  details?: string; // Технические детали ошибки
}
```

---

## 1. Create Case Draft (Создание черновика)
Создает новый кейс. Если пользователь авторизован, кейс привязывается к нему.

*   **URL:** `/api/public/create-case`
*   **Method:** `POST`
*   **Auth:** Optional (Bearer Token)

### Headers
| Key | Value | Description |
|---|---|---|
| Authorization | Bearer `<token>` | Опционально. Если не передать, создается с рандомным ownerId (в тестовом режиме). |

### Success Response (201 Created)
```json
{
  "success": true,
  "message": "Case created successfully",
  "data": {
    "id": "d694b872-a8ce-4da4-a9c4-b931e75b3bb4"
  }
}
```

### Error Responses
*   **500 Internal Server Error**
    *   `get id failed` (если не удалось извлечь ID пользователя)
    *   `case create failed`

---

## 2. Upload Chunk (Загрузка файла)
Загрузка файлов (видео/PDF) чанками. PDF автоматически конвертируется в слайды при завершении загрузки.

*   **URL:** `/api/public/upload/:caseId`
*   **Method:** `POST`
*   **Content-Type:** `multipart/form-data`

### Path Parameters
| Name | Type | Description |
|---|---|---|
| caseId | string (UUID) | ID кейса |

### Form Data
| Key | Type | Description |
|---|---|---|
| fileName | string | Имя файла (например, `video.mp4` или `presentation.pdf`) |
| chunkIndex | number | Индекс текущего чанка (начиная с 0) |
| totalChunks | number | Общее количество чанков |
| chunk | binary | Бинарные данные текущей части файла |

### Success Response (Chunk Saved)
Возвращается после каждого чанка, кроме последнего.
```json
{
  "success": true,
  "message": "Chunk received",
  "data": {
    "status": "chunk_saved",
    "message": "Chunk 1/5 saved"
  }
}
```

### Success Response (Upload Completed)
Возвращается после загрузки последнего чанка.
```json
{
  "success": true,
  "message": "File uploaded and merged successfully",
  "data": {
    "status": "completed",
    "filePath": "storage/final/.../file.pdf",
    "message": "File uploaded and merged successfully"
  }
}
```

### Error Responses
*   **400 Bad Request**
    *   `invalid case id`
    *   `Invalid chunkIndex` / `Invalid totalChunks`
    *   `Chunk file is missing`
*   **500 Internal Server Error**
    *   `Failed to create temp dir`
    *   `Failed to save chunk`
    *   `Failed to check chunks`
    *   `Error merging file`
    *   `Error processing PDF` (ошибка конвертации)
    *   `failed to update file name` (ошибка БД)

---

## 3. Change Name & Description (Обновление инфо)
Обновляет заголовок и описание кейса.

*   **URL:** `/api/public/update/:caseId`
*   **Method:** `POST`
*   **Content-Type:** `application/json`

### Request Body
```json
{
  "new_title": "My New Case Title",
  "new_description": "Updated description text"
}
```

### Success Response (200 OK)
```json
{
  "success": true,
  "message": "name and description changed successfully",
  "data": null
}
```

### Error Responses
*   **400 Bad Request**
    *   `invalid case id`
    *   `failed to parse change title and description request body` (неверный JSON)
*   **500 Internal Server Error**
    *   `failed to change title and description` (ошибка БД)

---

## 4. Generate Video (Генерация видео)
Запускает процесс генерации видео на основе переданных настроек.

*   **URL:** `/api/public/generate-video/:caseId`
*   **Method:** `POST`
*   **Content-Type:** `application/json`

### Query Parameters
| Name | Type | Description |
|---|---|---|
| full_screen | boolean | Опционально. Дефолт `false`. |

### Request Body
Структура `VideoRequest`:
```json
{"video_request": {
  "input": [
    {
      "scriptText": "Добрый день, уважаемые жюри, я представляю вам наш проект гроуфай. Я умею сама переключать [next-slide] слайды, основываясь на вашем суфлёре. [next-slide]. Тут без логотипа",
      "avatar": "anna_costume1_cameraA",
      "avatarSettings": {
        "horizontalAlign": "center",
        "scale": 1,
        "style": "rectangular",
        "voice": "",
        "seamless": false
      },
      "background": "white_cafe",
      "backgroundSettings": {
        "videoSettings": {
          "shortBackgroundContentMatchMode": "freeze",
          "longBackgroundContentMatchMode": "trim"
        }
      }
    }
  ],
  "test": true,
  "title": "Demo video 4",
  "visibility": "private",
  "aspectRatio": "4:5",
  "description": "Уральская проектная смена",
  "soundtrack": "corporate"
}
}
```

### Success Response (200 OK)
```json
{
  "success": true,
  "message": "Video generation in progress",
  "data": null
}
```

### Error Responses
*   **400 Bad Request**
    *   `invalid case id`
    *   `invalid full_screen`
    *   `failed to parse generate video request body`
*   **500 Internal Server Error**
    *   `generate video failed`

---

## 5. Poll Case (Статус кейса)
Проверяет, готов ли кейс (или видео).

*   **URL:** `/api/public/poll/:caseId`
*   **Method:** `GET`

### Success Response (200 OK)
```json
{
  "success": true,
  "message": "Case polling successful",
  "data": {
    "is_ready": true, // false если еще в процессе
    "video_status": "completed"
  }
}
```

### Error Responses
*   **400 Bad Request**
    *   `invalid case id`
*   **500 Internal Server Error**
    *   `poll case failed`

---

## 6. Generate Prompts (Генерация вопросов)
Генерирует вопросы или промпты для видео через AI (GigaChat).

*   **URL:** `/api/public/generate-prompts`
*   **Method:** `GET` (Примечание: принимает Body, что нестандартно для GET, но так реализовано)
*   **Content-Type:** `application/json`

### Request Body
Структура `QuestionRequest`:
```json
{
  "model": "GigaChat", // Имя модели
  "stream": false,
  "update_interval": 0,
  "messages": [
    {
      "role": "user",
      "content": "Сгенерируй вопросы по теме..."
    },
    {
      "role": "system",
      "content": "Ты полезный ассистент..."
    }
  ]
}
```

### Success Response (200 OK)
```json
{
  "success": true,
  "message": "generate prompts successfully",
  "data": {
    "prompts": {
      "questions_prompt": "Текст промпта для вопросов...",
      "video_prompts": [
        {
          "id": 1,
          "prompt": "Сцена 1: Описание..."
        },
        {
          "id": 2,
          "prompt": "Сцена 2: Описание..."
        }
      ]
    }
  }
}
```

### Error Responses
*   **400 Bad Request**
    *   `failed to parse generate prompts request body`
*   **500 Internal Server Error**
    *   `generate prompts failed`

---

## 7. Stream Video (Просмотр видео)
Отдает видеопоток для просмотра в браузере.

*   **URL:** `/api/public/stream-video/:caseId`
*   **Method:** `GET`

### Success Response
*   **Status:** 200 OK / 206 Partial Content
*   **Headers:** `Content-Type: video/mp4`, `Content-Range: ...`
*   **Body:** Video stream binary data.

### Error Responses
*   **400 Bad Request**
    *   `Invalid caseId format`
*   **404 Not Found**
    *   `File not found` (Видео еще не сгенерировано или удалено)

---

## 8. Download Video (Скачивание видео)
Инициирует скачивание файла браузером.

*   **URL:** `/api/public/download-video/:caseId`
*   **Method:** `GET`

### Success Response
*   **Status:** 200 OK
*   **Headers:** `Content-Disposition: attachment; filename="growfy-..."`
*   **Body:** Video binary file.

### Error Responses
*   **400 Bad Request**
    *   `Invalid caseId format`
*   **404 Not Found**
    *   `File not found`

---

## 9. Get Cases By User (Мои кейсы)
Получает список кейсов текущего авторизованного пользователя.

*   **URL:** `/api/public/user-cases`
*   **Method:** `GET`
*   **Auth:** Required (Bearer Token)

### Headers
| Key | Value | Description |
|---|---|---|
| Authorization | Bearer `<token>` | Обязательно. ID пользователя берется из токена. |

### Success Response (200 OK)
```json
{
  "success": true,
  "message": "get cases successfully",
  "data": {
    "cases": [
      {
        "id": "uuid-string",
        "owner_id": "uuid-string",
        "title": "Case Title",
        "description": "Desc",
        "is_ready": true,
        "created_at": 1700000000,
        "updated_at": 1700000000,
        "file_name": "video.mp4",
        "total_slides": 5,
        "video": null,
        "questions": null
      }
    ]
  }
}
```

### Error Responses
*   **500 Internal Server Error**
    *   `Internal Server Error` (если не удалось определить ID пользователя)
    *   `get cases by user id` (ошибка получения данных)

---

## 10. Get All Cases (Все кейсы)
Получает список всех кейсов в системе.

*   **URL:** `/api/public/all-cases`
*   **Method:** `GET`

### Success Response (200 OK)
```json
{
  "success": true,
  "message": "got all cases successfully",
  "data": {
    "cases": [
      {
        "id": "uuid-string",
        "title": "Case Title",
        // ... поля кейса
      }
    ]
  }
}
```

### Error Responses
*   **500 Internal Server Error**
    *   `get all cases` (ошибка получения данных)

---

## Структуры данных (TypeScript Interfaces)

```typescript
// Основной запрос на генерацию видео
interface VideoRequest {
  video_request: VideoReq;
}

interface VideoReq {
  input: VideoInput[];
  test: boolean;
  title: string;
  visibility: string;
  aspectRatio: string;
  description: string;
  soundtrack: string;
}

interface VideoInput {
  scriptText?: string;
  avatar: string;
  avatarSettings?: AvatarSettings;
  background: string;
  backgroundSettings?: BackgroundSettings;
}

interface AvatarSettings {
  horizontalAlign?: string;
  scale?: number;
  style?: string;
  voice?: string;
  seamless?: boolean;
}

interface BackgroundSettings {
  videoSettings?: {
    shortBackgroundContentMatchMode?: string;
    longBackgroundContentMatchMode?: string;
  };
}

// Запрос на генерацию промптов
interface QuestionRequest {
  model: string;
  messages: Message[];
  stream: boolean;
  update_interval: number;
}

interface Message {
  role: string; // "user", "system", "assistant"
  content: string;
}

// Ответ генерации промптов
interface GeneratedPrompts {
  questions_prompt: string;
  video_prompts: {
    id: number;
    prompt: string;
  }[];
}

// Структура Кейса
interface Case {
  id: string; // UUID
  owner_id: string; // UUID
  title: string;
  description: string;
  video: Video | null;
  file_name: string;
  total_slides: number;
  questions: Questions | null;
  is_ready: boolean;
  created_at: number; // Unix timestamp
  updated_at: number; // Unix timestamp
}

interface Video {
  id: string;
  prompt: string;
  result: string;
}

interface Questions {
  prompt: string;
  questions_list: Question[];
}

interface Question {
  name: string;
  number: number;
  recommended_answer: string;
  has_answer_variants: boolean;
  answer_variants: AnswerVariant[];
  right_answer_variants: number[];
}

interface AnswerVariant {
  id: number;
  name: string;
}
```
