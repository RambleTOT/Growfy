// src/components/course/CourseViewPage.tsx
import React, { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Button } from "../../ui/Button";
import { colors } from "../../theme";
import { docxFileToText } from "../../utils/docxToText";
import { getApiBaseCandidates, streamVideoUrl, downloadVideoUrl } from "../../api/growfyApi";

export const CourseViewPage: React.FC = () => {
  const navigate = useNavigate();
  const { id } = useParams();
  const apiBase = getApiBaseCandidates()[0] || "/api/public";
  const [manualId, setManualId] = useState<string>("");
  const [transcriptText, setTranscriptText] = useState<string>("");
  const [transcriptStatus, setTranscriptStatus] = useState<string>("");
  const [transcriptError, setTranscriptError] = useState<string>("");
  const caseId = id || manualId.trim();

  const videoSrc = useMemo(() => (caseId ? streamVideoUrl(apiBase, caseId) : ""), [apiBase, caseId]);
  const downloadSrc = useMemo(
    () => (caseId ? downloadVideoUrl(apiBase, caseId) : ""),
    [apiBase, caseId]
  );

  const cleanTranscript = useMemo(
    () => transcriptText.replace(/\[next-slide(?:s)?\]/gi, "").trim(),
    [transcriptText]
  );

  const handleTranscriptFile = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    setTranscriptError("");
    setTranscriptStatus("Читаем файл...");
    try {
      if (file.name.toLowerCase().endsWith(".docx")) {
        const text = await docxFileToText(file);
        setTranscriptText(text || "");
      } else {
        const text = await file.text();
        setTranscriptText(text || "");
      }
      setTranscriptStatus("Текст загружен");
    } catch (e: any) {
      setTranscriptError(e?.message || "Не удалось прочитать файл");
      setTranscriptStatus("");
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
        }}
      >
        <div style={{ fontSize: 14 }}>Видео 3/12</div>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            style={{
              width: 36,
              height: 36,
              borderRadius: 999,
              border: "1px solid #5A6650",
              background: "transparent",
              cursor: "pointer",
            }}
          >
            ←
          </button>
          <button
            style={{
              width: 36,
              height: 36,
              borderRadius: 999,
              border: "1px solid #5A6650",
              background: "transparent",
              cursor: "pointer",
            }}
          >
            →
          </button>
        </div>
      </div>

      {!id && (
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <input
            value={manualId}
            onChange={(e) => setManualId(e.target.value)}
            placeholder="caseId для просмотра"
            style={{
              flex: 1,
              height: 40,
              borderRadius: 12,
              border: "1px solid #D0D4C8",
              padding: "0 12px",
            }}
          />
          <Button
            variant="secondary"
            style={{ height: 40 }}
            onClick={() => setManualId((v) => v.trim())}
            disabled={!manualId.trim()}
          >
            Открыть
          </Button>
        </div>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 7fr) minmax(0, 5fr)",
          gap: 32,
        }}
      >
        <div>
          <div
            style={{
              borderRadius: 20,
              background: "#000",
              height: 340,
              overflow: "hidden",
            }}
          >
            {videoSrc ? (
              <video
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
                controls
                src={videoSrc}
              />
            ) : (
              <div style={{ width: "100%", height: "100%", background: "#000" }} />
            )}
          </div>
          {downloadSrc && (
            <div style={{ marginTop: 10 }}>
              <a href={downloadSrc} style={{ fontSize: 13 }}>
                Скачать видео
              </a>
            </div>
          )}
        </div>
        <div>
          <h3 style={{ marginTop: 0, marginBottom: 10, fontSize: 18 }}>Суфлёр</h3>

          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
            <label
              style={{
                padding: "8px 12px",
                borderRadius: 12,
                border: "1px dashed rgba(90,102,80,0.7)",
                background: "#F7F8F5",
                cursor: "pointer",
                fontSize: 13,
              }}
            >
              Загрузить файл (DOCX/TXT)
              <input
                type="file"
                accept=".docx,.txt"
                style={{ display: "none" }}
                onChange={(e) => handleTranscriptFile(e.target.files)}
              />
            </label>
            {transcriptStatus && (
              <div style={{ fontSize: 12, color: colors.textSoft }}>{transcriptStatus}</div>
            )}
            {transcriptError && (
              <div style={{ fontSize: 12, color: "#8B2E2E" }}>{transcriptError}</div>
            )}
          </div>

          <textarea
            value={transcriptText}
            onChange={(e) => setTranscriptText(e.target.value)}
            placeholder="Введите текст суфлёра или загрузите файл"
            style={{
              width: "100%",
              minHeight: 140,
              borderRadius: 16,
              border: "1px solid rgba(0,0,0,0.08)",
              background: "#F7F8F5",
              padding: 12,
              fontSize: 14,
              lineHeight: 1.45,
              resize: "vertical",
            }}
          />

          <div
            style={{
              marginTop: 12,
              borderRadius: 18,
              background: "#F7F8F5",
              padding: 16,
              maxHeight: 220,
              overflow: "auto",
              fontSize: 14,
              whiteSpace: "pre-wrap",
              lineHeight: 1.45,
              color: colors.textMain,
            }}
          >
            {cleanTranscript || "Текст транскрипции появится здесь."}
          </div>
        </div>
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          marginTop: 16,
        }}
      >
        <Button variant="secondary" onClick={() => navigate("/courses")}>
          Выйти
        </Button>
        <Button>Редактировать</Button>
      </div>
    </div>
  );
};
