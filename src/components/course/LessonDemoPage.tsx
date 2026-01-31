// src/components/course/LessonDemoPage.tsx
// ✅ Реализация по обновлённой доке + фиксы:
// 1) порядок запросов: create-case -> upload -> generate-video -> poll (is_ready && video_status==="completed") -> показать видео
// 2) защита от двойного запуска useEffect (React 18 StrictMode dev)
// 3) если generate-video отвечает "video already in progress" — НЕ ошибка, продолжаем poll
// 4) если poll временно падает 502/503/504 — НЕ падаем, продолжаем ретраить + делаем финальную проверку через stream-video
// 5) loader внутри плеера, логи под ним, подпись у суфлёра снизу убрана

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Button } from "../../ui/Button";
import { Card } from "../../ui/Card";
import { colors } from "../../theme";
import {
  createCaseDraft,
  uploadFileChunked,
  generateVideo,
  streamVideoUrl,
  getApiBaseCandidates,
  // ✅ новые функции из growfyApi.ts (добавь их туда, как я писал)
  pollCaseSafe,
  checkStreamAvailable,
  type PollResult,
} from "../../api/growfyApi";

type LocationState = {
  scriptText?: string;
  deckFile?: File;
  avatarId?: string;
  voiceId?: string;
  formatId?: string;
  demoToken?: string;
};

type DemoCache = {
  caseId: string;
  signature: string;
  signatureNoDeck: string;
  generated: boolean;
  ready: boolean;
};

const DEMO_CACHE_KEY = "growfy_demo_cache_v1";

function parseSlides(raw: string): string[] {
  if (!raw) return [];
  return raw
    .split(/\[next-slide(?:s)?\]/i)
    .filter((s): s is string => typeof s === "string")
    .map((s) => s.replace(/\r/g, "").trim())
    .filter(Boolean);
}

function first3SlidesWithMarkers(raw: string): string {
  const slides = parseSlides(raw).slice(0, 3);
  if (slides.length === 0) return "";
  const lower = raw.toLowerCase();
  const marker = lower.includes("[next-slides]") ? "[next-slides]" : "[next-slide]";
  return slides.join(`\n${marker}\n`).trim();
}

function isAlreadyInProgressError(err: any): boolean {
  const msg = (err?.message || String(err || "")).toLowerCase();
  return msg.includes("already in progress") || msg.includes("video already in progress");
}

export const LessonDemoPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state || {}) as LocationState;

  const scriptText = state.scriptText ?? "";
  const deckFile = state.deckFile;
  const avatarId = state.avatarId ?? "";
  const voiceId = state.voiceId ?? "";
  const formatId = state.formatId ?? "";
  const demoToken = state.demoToken ?? "";
  const caseIdFromState = (state as { caseId?: string }).caseId ?? "";

  const cleanedTranscript = useMemo(
    () => (scriptText || "").replace(/\[next-slide(?:s)?\]/gi, "").trim(),
    [scriptText]
  );

  const [runKey, setRunKey] = useState(0);

  const [apiBase, setApiBase] = useState<string>("");
  const [status, setStatus] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [caseId, setCaseId] = useState<string>("");
  const [isBusy, setIsBusy] = useState<boolean>(true);
  const [isReady, setIsReady] = useState<boolean>(false);
  const [videoUrl, setVideoUrl] = useState<string>("");
  const startedRunKeyRef = useRef<number | null>(null);

  const buildSignature = (includeDeck: boolean) =>
    [
      scriptText?.length || 0,
      includeDeck ? deckFile?.name || "" : "",
      includeDeck ? deckFile?.size || 0 : 0,
      avatarId,
      voiceId,
      formatId,
      demoToken || "",
    ].join("|");

  const readDemoCache = (): DemoCache | null => {
    try {
      const raw = sessionStorage.getItem(DEMO_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as DemoCache;
      if (!parsed?.caseId || !parsed?.signature) return null;
      return parsed;
    } catch {
      return null;
    }
  };

  const writeDemoCache = (patch: Partial<DemoCache>) => {
    const current = readDemoCache();
    const next = { ...current, ...patch } as DemoCache;
    sessionStorage.setItem(DEMO_CACHE_KEY, JSON.stringify(next));
  };

  const log = (_msg: string, _extra?: any) => {};

  const videoSrc = useMemo(() => {
    if (!caseId || !isReady || !apiBase) return "";
    return streamVideoUrl(apiBase, caseId);
  }, [apiBase, caseId, isReady]);

  useEffect(() => {
    if (!videoSrc) return;
    setVideoUrl(videoSrc);
  }, [videoSrc]);

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      if (startedRunKeyRef.current === runKey) return;
      startedRunKeyRef.current = runKey;

      setError("");
      setStatus("Старт...");
      setIsBusy(true);
      setIsReady(false);
      setApiBase("");
      setCaseId("");
      setVideoUrl("");

      const baseCandidate = getApiBaseCandidates()[0] || "/api/public";
      setApiBase(baseCandidate);
      log("API_BASE candidates", { list: getApiBaseCandidates() });
      log("apiBase selected", { base: baseCandidate });
      log("state snapshot", {
        hasScript: Boolean(scriptText),
        scriptLen: scriptText?.length || 0,
        hasDeckFile: Boolean(deckFile),
        deckFileType: deckFile ? deckFile.constructor?.name : null,
        deckFileName: (deckFile as File | undefined)?.name,
        deckFileSize: (deckFile as File | undefined)?.size,
        avatarId,
        voiceId,
        formatId,
      });

      const signature = buildSignature(true);
      const signatureNoDeck = buildSignature(false);
      const cached = readDemoCache();
      const canReuse =
        runKey === 0 &&
        cached?.caseId &&
        cached.generated &&
        (cached.signature === signature ||
          (!deckFile && cached.signatureNoDeck === signatureNoDeck) ||
          (!deckFile && caseIdFromState && cached.caseId === caseIdFromState));

      const pollUntilReady = async (targetId: string) => {
        setStatus("Ожидаем готовность...");
        const maxAttempts = 300; // ~10 минут при 2s интервале

        for (let i = 0; i < maxAttempts; i++) {
          if (cancelled) return;

          const p: PollResult = await pollCaseSafe(targetId, { log });
          if (cancelled) return;

          if (p.ok) {
            const vs = (p.data.video_status || "").toLowerCase();

            const done = p.data.is_ready && vs === "completed";
            if (done) {
              setIsReady(true);
              setIsBusy(false);
              setStatus("Видео готово!");
              log("poll: ready", { video_status: p.data.video_status });
              writeDemoCache({ ready: true });
              return;
            }

            setStatus(
              `Ожидание... (${i + 1}/${maxAttempts})` +
                (p.data.video_status ? ` · статус: ${p.data.video_status}` : "")
            );
            await new Promise((r) => setTimeout(r, 2000));
            continue;
          }

          if (p.temporary) {
            const hint =
              p.status === 502
                ? "502 Bad Gateway"
                : p.status === 503
                  ? "503 Service Unavailable"
                  : p.status === 504
                    ? "504 Gateway Timeout"
                    : "временная ошибка сети/сервера";

            setStatus(
              `Сервер временно недоступен: ${hint}. Пробуем ещё... (${i + 1}/${maxAttempts})`
            );

            const streamOk = await checkStreamAvailable(baseCandidate, targetId, { log });
            if (streamOk) {
              setIsReady(true);
              setIsBusy(false);
              setStatus("Видео готово!");
              log("ready by stream-check");
              writeDemoCache({ ready: true });
              return;
            }

            await new Promise((r) => setTimeout(r, 2000));
            continue;
          }

          throw new Error(p.message);
        }

        throw new Error("Таймаут ожидания готовности видео");
      };

      if (canReuse) {
        setCaseId(cached.caseId);
        setStatus("Проверяем готовность видео...");
        if (cached.ready) {
          setIsReady(true);
          setIsBusy(false);
          setVideoUrl(streamVideoUrl(baseCandidate, cached.caseId));
          return;
        }
        await pollUntilReady(cached.caseId);
        return;
      }

      if (runKey > 0 || demoToken) {
        sessionStorage.removeItem(DEMO_CACHE_KEY);
      }

      // guards
      if (!scriptText) {
        log("guard: missing scriptText");
        setError("Нет текста суфлёра. Вернитесь назад и загрузите .docx");
        setIsBusy(false);
        setStatus("");
        return;
      }
      if (!deckFile) {
        log("guard: missing deckFile");
        setError("Нет файла презентации. Вернитесь назад и загрузите презентацию.");
        setIsBusy(false);
        setStatus("");
        return;
      }
      if (!(deckFile instanceof File)) {
        log("guard: deckFile is not File", { type: typeof deckFile });
        setError("Файл презентации недоступен. Попробуйте загрузить заново.");
        setIsBusy(false);
        setStatus("");
        return;
      }
      if (!avatarId || !voiceId || !formatId) {
        log("guard: missing avatar/voice/format", { avatarId, voiceId, formatId });
        setError("Не выбраны аватар/голос/формат. Вернитесь назад и заполните параметры.");
        setIsBusy(false);
        setStatus("");
        return;
      }

      try {
        // 1) Create case
        setStatus("Создаём кейс...");
        log("create-case: start");
        const id = await createCaseDraft({ log });
        if (cancelled) return;

        setCaseId(id);
        log("create-case: ok", { caseId: id });
        writeDemoCache({
          caseId: id,
          signature,
          signatureNoDeck,
          generated: false,
          ready: false,
        });

        // 2) Upload deck (chunked)
        setStatus("Загружаем презентацию...");
        log("upload: start", { name: deckFile.name, size: deckFile.size });
        try {
          await uploadFileChunked(id, deckFile, {
            chunkSizeBytes: 1 * 1024 * 1024, // 1MB (меньше риск 504)
            onProgress: ({ percent, sentChunks, totalChunks }) => {
              if (cancelled) return;
              setStatus(`Загрузка презентации: ${percent}% (${sentChunks}/${totalChunks})`);
            },
            log,
          });
        } catch (uploadErr: any) {
          log("upload: error", { message: uploadErr?.message || String(uploadErr) });
          throw uploadErr;
        }

        if (cancelled) return;
        log("upload: ok");

        // 3) Generate video (берём первые 3 слайда)
        const script3 = first3SlidesWithMarkers(scriptText);
        setStatus("Запускаем генерацию...");
        log("generate-video: start", { scriptLen: script3.length, avatarId, voiceId, formatId });
        try {
          await generateVideo(
            id,
            {
              video_request: {
                input: [
                  {
                    scriptText: script3,
                    avatar: avatarId,
                    avatarSettings: {
                      horizontalAlign: "center",
                      scale: 1,
                      style: "rectangular",
                      voice: voiceId,
                      seamless: false,
                    },
                    background: "white_cafe",
                    backgroundSettings: {
                      videoSettings: {
                        shortBackgroundContentMatchMode: "freeze",
                        longBackgroundContentMatchMode: "trim",
                      },
                    },
                  },
                ],
                test: false,
                title: "Demo video",
                visibility: "private",
                aspectRatio: "4:5",
                description: "Demo generate from UI",
                soundtrack: "corporate",
              },
            },
            undefined,
            { log }
          );

          if (cancelled) return;
          log("generate-video: ok");
          writeDemoCache({ generated: true });
        } catch (genErr: any) {
          // ✅ НЕ ошибка: уже запущено
          if (isAlreadyInProgressError(genErr)) {
            log("generate-video: already in progress (continue polling)");
            writeDemoCache({ generated: true });
          } else {
            throw genErr;
          }
        }

        // 4) Poll until is_ready && video_status === "completed"
        await pollUntilReady(id);
      } catch (e: any) {
        if (cancelled) return;

        const msg = e?.message || String(e);
        setError(
          msg.includes("502") || msg.includes("503") || msg.includes("504")
            ? "Сервер временно недоступен. Попробуйте ещё раз позже."
            : msg
        );

        setIsBusy(false);
        setStatus("");
        log("ERROR", { message: msg });
      }
    };

    run();

    return () => {
      cancelled = true;
      startedRunKeyRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runKey]);

  const showLoader = !videoUrl; // loader пока видео не доступно

  return (
    <div style={{ maxWidth: 1180, margin: "0 auto" }}>
      {/* Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 16,
          marginBottom: 18,
        }}
      >
        <div>
          <div
            style={{
              fontSize: 13,
              letterSpacing: "0.16em",
              textTransform: "uppercase",
              color: colors.textSoft,
              marginBottom: 8,
            }}
          >
            COMPANY NAME
          </div>
          <div style={{ fontSize: 34, fontWeight: 600, marginBottom: 8 }}>Демо видео</div>
          <div style={{ fontSize: 14, color: colors.textSoft }}>
            Генерация запускается автоматически. Результат появится здесь.
          </div>
        </div>

        <div style={{ display: "flex", gap: 12 }}>
          <Button onClick={() => navigate(-1)} style={{ borderRadius: 999, height: 44 }}>
            ← Назад
          </Button>

          <Button
            onClick={() => setRunKey((k) => k + 1)}
            style={{ borderRadius: 999, height: 44 }}
            disabled={isBusy}
            title={isBusy ? "Идёт процесс..." : "Повторить запросы"}
          >
            Повторить
          </Button>

          <Button
            onClick={() =>
              navigate("/lesson/final", {
                state: {
                  caseId,
                  scriptText,
                  deckFile,
                  avatarId,
                  voiceId,
                  formatId,
                },
              })
            }
            style={{ borderRadius: 999, height: 44 }}
            disabled={!isReady}
            title={!isReady ? "Дождитесь генерации" : "Продолжить"}
          >
            Продолжить
          </Button>
        </div>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 7fr) minmax(0, 5fr)",
          gap: 22,
          alignItems: "start",
        }}
      >
        {/* Player */}
        <Card style={{ padding: 18 }}>
          <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 12 }}>Превью видео</div>

          <div
            style={{
              position: "relative",
              width: "100%",
              borderRadius: 18,
              overflow: "hidden",
              border: "1px solid rgba(0,0,0,0.08)",
              background: "rgba(255,255,255,0.6)",
              aspectRatio: "16 / 9",
            }}
          >
            {videoUrl ? (
              <video
                controls
                preload="metadata"
                style={{
                  width: "100%",
                  height: "100%",
                  display: "block",
                  background: "black",
                }}
                src={videoUrl}
                crossOrigin="anonymous"
                onError={() => {
                  if (!apiBase || !caseId) return;
                  const fallback = `${apiBase}/download-video/${caseId}`;
                  if (videoUrl !== fallback) {
                    setVideoUrl(fallback);
                    return;
                  }
                  setError(
                    "Не удалось загрузить видео-поток. Проверьте stream-video/download-video и готовность кейса."
                  );
                }}
              />
            ) : (
              <div style={{ width: "100%", height: "100%" }} />
            )}

            {/* loader overlay */}
            {showLoader && (
              <>
                <style>{`
                  @keyframes growfySpin { to { transform: rotate(360deg); } }
                  @keyframes growfyPulse { 0%, 100% { opacity: .55; } 50% { opacity: 1; } }
                `}</style>

                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    padding: 18,
                    background:
                      "linear-gradient(180deg, rgba(247,248,245,0.55), rgba(247,248,245,0.85))",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: 10,
                      textAlign: "center",
                      padding: 18,
                      borderRadius: 18,
                      border: "1px solid rgba(0,0,0,0.08)",
                      background: "rgba(255,255,255,0.7)",
                      backdropFilter: "blur(6px)",
                      minWidth: 260,
                      maxWidth: 460,
                    }}
                  >
                    <div
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 999,
                        border: "4px solid rgba(90,102,80,0.25)",
                        borderTopColor: colors.primaryDark,
                        animation: "growfySpin 1s linear infinite",
                      }}
                    />
                    <div style={{ fontSize: 15, fontWeight: 800, color: colors.textMain }}>
                      {isBusy ? "Генерация видео..." : "Видео не готово"}
                    </div>
                    <div
                      style={{
                        fontSize: 13,
                        color: colors.textSoft,
                        animation: "growfyPulse 1.4s ease-in-out infinite",
                        whiteSpace: "pre-wrap",
                      }}
                    >
                      {status || "Ожидание..."}
                    </div>

                  </div>
                </div>
              </>
            )}
          </div>

          {/* Ошибки под плеером */}
          {error && (
            <div style={{ marginTop: 10, fontSize: 13, color: "#8B2E2E", whiteSpace: "pre-wrap" }}>
              {error}
            </div>
          )}

        </Card>

        {/* Teleprompter */}
        <Card style={{ padding: 18 }}>
          <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 12 }}>Суфлёр</div>

          <div
            style={{
              borderRadius: 18,
              border: "1px solid rgba(0,0,0,0.08)",
              background: "rgba(255,255,255,0.65)",
              padding: 14,
              minHeight: 320,
              maxHeight: 520,
              overflow: "auto",
              whiteSpace: "pre-wrap",
              lineHeight: 1.45,
              fontSize: 14,
              color: colors.textMain,
            }}
          >
            {scriptText ? cleanedTranscript || "Текст не найден" : "Нет текста суфлёра"}
          </div>

          {/* подпись снизу убрана */}
        </Card>
      </div>
    </div>
  );
};
