// src/components/course/LessonFinalPage.tsx
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Button } from "../../ui/Button";
import { Card } from "../../ui/Card";
import { colors } from "../../theme";
import {
  createCaseDraft,
  uploadFileChunked,
  generateVideo,
  getApiBaseCandidates,
  pollCaseSafe,
  checkStreamAvailable,
  streamVideoUrl,
  type PollResult,
} from "../../api/growfyApi";

type LocationState = {
  caseId?: string; // demo caseId
  scriptText?: string;
  deckFile?: File;
  avatarId?: string;
  voiceId?: string;
  formatId?: string;
};

type FullCache = {
  caseId: string;
  signature: string;
  signatureNoDeck: string;
  generated: boolean;
  ready: boolean;
};

const FULL_CACHE_KEY = "growfy_full_cache_v1";
const FULL_STATE_KEY = "growfy_full_state_v1";
const FULL_INFLIGHT_KEY = "growfy_full_inflight_v1";

function parseSlides(raw: string): string[] {
  if (!raw) return [];
  return raw
    .split(/\[next-slide(?:s)?\]/i)
    .filter((s): s is string => typeof s === "string")
    .map((s) => s.replace(/\r/g, "").trim())
    .filter(Boolean);
}

function buildChunks(raw: string, slidesPerChunk: number): string[] {
  const slides = parseSlides(raw);
  if (slides.length === 0) return [];
  const marker = raw.toLowerCase().includes("[next-slides]") ? "[next-slides]" : "[next-slide]";
  const chunks: string[] = [];

  for (let i = 0; i < slides.length; i += slidesPerChunk) {
    const part = slides.slice(i, i + slidesPerChunk).join(`\n${marker}\n`).trim();
    if (part) chunks.push(part);
  }

  return chunks;
}

export const LessonFinalPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state || {}) as LocationState;

  const readFullState = (): LocationState | null => {
    try {
      const raw = sessionStorage.getItem(FULL_STATE_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as LocationState;
    } catch {
      return null;
    }
  };

  const cachedState = readFullState();

  const demoCaseId = state.caseId ?? "";
  const deckFile = state.deckFile ?? cachedState?.deckFile;
  const caseId = cachedState?.caseId ?? "";
  const scriptText = state.scriptText ?? cachedState?.scriptText ?? "";
  const avatarId = state.avatarId ?? cachedState?.avatarId ?? "";
  const voiceId = state.voiceId ?? cachedState?.voiceId ?? "";
  const formatId = state.formatId ?? cachedState?.formatId ?? "";
  const [fullCaseId, setFullCaseId] = useState<string>(caseId);

  const [apiBase, setApiBase] = useState<string>("");
  const [status, setStatus] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [isBusy, setIsBusy] = useState<boolean>(true);
  const [isReady, setIsReady] = useState<boolean>(false);
  const [runKey, setRunKey] = useState(0);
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
    ].join("|");

  const readFullCache = (): FullCache | null => {
    try {
      const raw = sessionStorage.getItem(FULL_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as FullCache;
      if (!parsed?.caseId || !parsed?.signature) return null;
      return parsed;
    } catch {
      return null;
    }
  };

  const writeFullCache = (patch: Partial<FullCache>) => {
    const current = readFullCache();
    const next = { ...current, ...patch } as FullCache;
    sessionStorage.setItem(FULL_CACHE_KEY, JSON.stringify(next));
    if (next.ready) {
      sessionStorage.removeItem(FULL_INFLIGHT_KEY);
    }
  };

  const writeFullState = (fullCaseId: string) => {
    sessionStorage.setItem(
      FULL_STATE_KEY,
      JSON.stringify({ caseId: fullCaseId, scriptText, avatarId, voiceId, formatId })
    );
  };

  const log = (_msg: string, _extra?: any) => {};

  useEffect(() => {
    if (caseId) setFullCaseId(caseId);
  }, [caseId]);

  const videoSrc = useMemo(() => {
    if (!fullCaseId || !isReady || !apiBase) return "";
    return streamVideoUrl(apiBase, fullCaseId);
  }, [apiBase, fullCaseId, isReady]);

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
      setVideoUrl("");

      const baseCandidate = getApiBaseCandidates()[0] || "/api/public";
      setApiBase(baseCandidate);

      log("API_BASE candidates", { list: getApiBaseCandidates() });
      log("apiBase selected", { base: baseCandidate });

      if (!scriptText || !avatarId || !formatId) {
        setIsBusy(false);
        setStatus("");
        setError("Недостаточно данных для генерации полного видео. Вернитесь назад.");
        return;
      }

      const signature = buildSignature(true);
      const signatureNoDeck = buildSignature(false);
      const inflight = sessionStorage.getItem(FULL_INFLIGHT_KEY);
      if (runKey > 0) {
        sessionStorage.removeItem(FULL_CACHE_KEY);
      }

      const cached = readFullCache();
      if (cached?.caseId && caseId && cached.caseId !== caseId) {
        sessionStorage.removeItem(FULL_CACHE_KEY);
      }
      const canReuse =
        runKey === 0 &&
        cached?.caseId &&
        cached.generated &&
        (cached.signature === signature ||
          (!deckFile && cached.signatureNoDeck === signatureNoDeck));

      const pollUntilReady = async (targetId: string) => {
        setStatus("Ожидаем готовность полного видео...");
        const maxAttempts = 600; // ~20 минут при 2s интервале

        for (let i = 0; i < maxAttempts; i++) {
          if (cancelled) return;

          const p: PollResult = await pollCaseSafe(targetId, { log });
          if (cancelled) return;

          if (p.ok) {
            const vs = (p.data.video_status || "").toLowerCase();

            const done = p.data.is_ready && vs === "completed";
            if (done) {
              // Иногда статус уже готов, но stream ещё не успел подняться
              const streamOk = await checkStreamAvailable(baseCandidate, targetId, { log });
              if (streamOk) {
                setIsReady(true);
                setIsBusy(false);
                setStatus("Полное видео готово!");
                log("poll: ready", { video_status: p.data.video_status });
                writeFullCache({ ready: true });
                return;
              }
              setStatus("Подготавливаем видео...");
              await new Promise((r) => setTimeout(r, 2000));
              continue;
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

            const rayHint = p.rayId ? ` · RayID: ${p.rayId}` : "";
            setStatus(
              `Сервер временно недоступен: ${hint}. Пробуем ещё... (${i + 1}/${maxAttempts})${rayHint}`
            );

            const streamOk = await checkStreamAvailable(baseCandidate, targetId, { log });
            if (streamOk) {
              setIsReady(true);
              setIsBusy(false);
              setStatus("Полное видео готово! (проверено по stream-video)");
              log("ready by stream-check", { rayId: p.rayId || null });
              writeFullCache({ ready: true });
              return;
            }

            await new Promise((r) => setTimeout(r, 2000));
            continue;
          }

          throw new Error(p.message);
        }

        throw new Error("Таймаут ожидания готовности полного видео");
      };

      if (inflight && cached?.caseId) {
        setFullCaseId(cached.caseId);
        await pollUntilReady(cached.caseId);
        return;
      }

      if (canReuse) {
        if (cached?.signature !== signature) {
          log("reuse: signature changed, continue polling existing case", {
            cachedSignature: cached?.signature,
            signature,
            caseId: cached?.caseId,
          });
        }
        setFullCaseId(cached.caseId);
        setStatus("Проверяем готовность полного видео...");
        if (cached.ready) {
          setIsReady(true);
          setIsBusy(false);
          setVideoUrl(streamVideoUrl(baseCandidate, cached.caseId));
          return;
        }
        await pollUntilReady(cached.caseId);
        return;
      }

      let fullCaseId = caseId;
      if (!fullCaseId) {
        if (!deckFile) {
          setIsBusy(false);
          setStatus("");
          setError("Нет файла презентации. Вернитесь назад и загрузите презентацию.");
          return;
        }

        setStatus("Создаём кейс для полного видео...");
        fullCaseId = await createCaseDraft({ log });
        if (cancelled) return;
        setFullCaseId(fullCaseId);

        writeFullCache({
          caseId: fullCaseId,
          signature,
          signatureNoDeck,
          generated: false,
          ready: false,
        });
        writeFullState(fullCaseId);

        setStatus("Загружаем презентацию...");
        await uploadFileChunked(fullCaseId, deckFile, {
          chunkSizeBytes: 1 * 1024 * 1024,
          onProgress: ({ percent, sentChunks, totalChunks }) => {
            if (cancelled) return;
            setStatus(`Загрузка презентации: ${percent}% (${sentChunks}/${totalChunks})`);
          },
          log,
        });
      }

      const inflightKey = `${fullCaseId}:${signature}`;
      sessionStorage.setItem(FULL_INFLIGHT_KEY, inflightKey);

      try {
        // 1) Generate full video (текст суфлера разбиваем на части)
        const chunks = buildChunks(scriptText, 3);
        if (chunks.length === 0) throw new Error("Пустой суфлер: нечего генерировать");

        setStatus("Запускаем генерацию полного видео...");
        await generateVideo(
          fullCaseId,
          {
            video_request: {
              input: chunks.map((part) => ({
                scriptText: part,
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
              })),
              test: false,
              title: "Full video",
              visibility: "private",
              aspectRatio: "4:5",
              description: "Full generate from UI",
              soundtrack: "corporate",
            },
          },
          undefined,
          { log }
        );

        if (cancelled) return;
        writeFullCache({ caseId: fullCaseId, signature, generated: true, ready: false });

        // 2) Poll until is_ready && video_status === "completed"
        await pollUntilReady(fullCaseId);
      } catch (e: any) {
        if (cancelled) return;

        const msg = e?.message || String(e);
        setError(
          msg.includes("502")
            ? "API сейчас недоступен (502 Bad Gateway). Это ошибка на стороне growfy.tech."
            : msg.includes("504")
              ? "API не успел ответить (504 Gateway Timeout). Перегруз/таймаут на стороне сервера."
              : msg
        );

        setIsBusy(false);
        setStatus("");
        log("ERROR", { message: msg, rayId: null });
      }
    };

    run();

    return () => {
      cancelled = true;
      startedRunKeyRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runKey]);

  const showLoader = !videoUrl;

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
          <div style={{ fontSize: 34, fontWeight: 600, marginBottom: 8 }}>Полное видео</div>
          <div style={{ fontSize: 14, color: colors.textSoft }}>
            После демо запускаем полную генерацию. Ошибки и логи — под плеером.
          </div>
        </div>

        <div style={{ display: "flex", gap: 12 }}>
          <Button onClick={() => navigate(-1)} style={{ borderRadius: 999, height: 44 }}>
            ← Назад
          </Button>

          <Button
            variant="secondary"
            onClick={() =>
              navigate("/lesson/demo", {
                state: {
                  caseId: demoCaseId,
                  scriptText,
                  avatarId,
                  voiceId,
                  formatId,
                },
              })
            }
            style={{ borderRadius: 999, height: 44 }}
            disabled={!caseId}
            title={!caseId ? "Нет данных кейса" : "Вернуться к демо"}
          >
            К демо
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
            onClick={() => navigate("/courses")}
            style={{ borderRadius: 999, height: 44 }}
            disabled={!isReady}
            title={!isReady ? "Дождитесь генерации" : "Выйти"}
          >
            Выйти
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
          <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 12 }}>Полное видео</div>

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
                    log("video: fallback to download-video", { url: fallback });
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
                      {isBusy ? "Генерация полного видео..." : "Видео не готово"}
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

          {error && (
            <div style={{ marginTop: 10, fontSize: 13, color: "#8B2E2E", whiteSpace: "pre-wrap" }}>
              {error}
            </div>
          )}

        </Card>

        {/* Transcript */}
        <Card style={{ padding: 18 }}>
          <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 12 }}>Текст суфлера</div>
          <div style={{ fontSize: 13, color: colors.textSoft, marginBottom: 8 }}>
            Полный текст, который был отправлен в генерацию.
          </div>
          <div
            style={{
              borderRadius: 12,
              border: "1px solid rgba(0,0,0,0.08)",
              padding: 12,
              background: "rgba(255,255,255,0.6)",
              maxHeight: 520,
              overflow: "auto",
              whiteSpace: "pre-wrap",
              fontSize: 14,
              lineHeight: 1.55,
            }}
          >
            {scriptText || "(пусто)"}
          </div>
        </Card>
      </div>
    </div>
  );
};
