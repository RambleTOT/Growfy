// src/components/course/CoursesListPage.tsx
import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Card } from "../../ui/Card";
import { Button } from "../../ui/Button";
import { colors } from "../../theme";
import { getAllCases, type CaseSummary } from "../../api/growfyApi";

export const CoursesListPage: React.FC = () => {
  const navigate = useNavigate();

  const [items, setItems] = useState<CaseSummary[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>("");

  const load = async () => {
    setIsLoading(true);
    setError("");
    try {
      const data = await getAllCases();
      setItems(data);
    } catch (e: any) {
      setError(e?.message || "Не удалось получить список кейсов");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const hasVideo = (item: CaseSummary) => {
    if (item.video) return true;
    if (item.file_name) return true;
    if (item.is_ready) return true;
    if (typeof item.video_status === "string") {
      return item.video_status.toLowerCase() === "completed";
    }
    return false;
  };

  const list = useMemo(() => (items || []).filter(hasVideo), [items]);

  const coverGradients = [
    "linear-gradient(135deg, #D7E2C8 0%, #A6C27A 55%, #7FA452 100%)",
    "linear-gradient(140deg, #E3E7D6 0%, #B8C7A6 55%, #6F8B5B 100%)",
    "linear-gradient(145deg, #D8E0D2 0%, #9FB28D 55%, #5D7A4F 100%)",
    "linear-gradient(135deg, #E1E6D6 0%, #C7D3B3 55%, #8CA46E 100%)",
    "linear-gradient(145deg, #D4DEC8 0%, #A5BE8C 55%, #6A8B54 100%)",
    "linear-gradient(135deg, #E8EBDD 0%, #B7C7AE 55%, #7A8F62 100%)",
  ];

  const generatedTitles = [
    "Старт курса: базовые принципы",
    "Практикум по рабочим ситуациям",
    "Навыки общения и сервис",
    "Уверенные ответы и сценарии",
    "Ежедневные стандарты качества",
    "Быстрый ввод в процесс",
    "Проверенные шаги и правила",
    "Работа с вопросами и возражениями",
    "Клиентский путь: от запроса до результата",
    "Сложные случаи без стресса",
    "Ясная коммуникация и тон",
    "Сильная команда: единый подход",
  ];

  const descriptions = [
    "Короткий вводный курс: цели, структура и формат прохождения.",
    "Практика на примерах: разбор типовых ситуаций и решений.",
    "Конспект ключевых правил с понятной логикой и примерами.",
    "Пошаговая схема действий для повседневных задач.",
    "Мини‑гайд: что важно запомнить и как применять.",
    "Фокус на навыках коммуникации и уверенной подаче.",
    "Собранные правила для уверенной работы в потоке.",
    "Чёткий алгоритм: что делать и в каком порядке.",
    "Работаем над качеством сервиса и стабильностью результата.",
    "Ключевые ошибки и способы их избежать.",
  ];

  const pickIndex = (id: string, mod: number) => {
    let acc = 0;
    for (let i = 0; i < id.length; i++) acc = (acc + id.charCodeAt(i)) % mod;
    return acc;
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ fontSize: 18, fontWeight: 700 }}>Все курсы</div>
        <Button
          variant="secondary"
          style={{ height: 36, borderRadius: 999 }}
          onClick={load}
          disabled={isLoading}
        >
          {isLoading ? "Загрузка..." : "Обновить"}
        </Button>
      </div>

      {error && (
        <div style={{ fontSize: 13, color: "#8B2E2E" }}>
          {error}
        </div>
      )}

      {!isLoading && list.length === 0 && !error && (
        <div style={{ fontSize: 14, color: colors.textSoft }}>
          Пока нет кейсов.
        </div>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
          gap: 24,
        }}
      >
        {list.map((item) => {
          const title = generatedTitles[pickIndex(item.id, generatedTitles.length)];
          const description = descriptions[pickIndex(item.id, descriptions.length)];
          const gradient = coverGradients[pickIndex(item.id, coverGradients.length)];
          return (
            <Card
              key={item.id}
              style={{
                padding: 0,
                overflow: "hidden",
                display: "flex",
                flexDirection: "column",
                boxShadow: "0 18px 40px rgba(0,0,0,0.06)",
              }}
            >
              <div
                style={{
                  height: 160,
                  background: gradient,
                  position: "relative",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    background:
                      "radial-gradient(circle at 20% 20%, rgba(255,255,255,0.45), rgba(255,255,255,0) 55%)",
                  }}
                />
                <div
                  style={{
                    position: "absolute",
                    right: -18,
                    top: -26,
                    width: 120,
                    height: 120,
                    borderRadius: "50%",
                    background: "rgba(255,255,255,0.25)",
                  }}
                />
              </div>
              <div style={{ padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ fontSize: 16, fontWeight: 600, minHeight: 44 }}>
                  {title}
                </div>
                <div style={{ fontSize: 13, color: colors.textSoft }}>{description}</div>
                <div
                  style={{
                    marginTop: 8,
                    display: "flex",
                    justifyContent: "flex-end",
                    gap: 8,
                  }}
                >
                  <Button
                    variant="secondary"
                    style={{ height: 36, paddingInline: 14 }}
                    onClick={() => navigate(`/course/view/${item.id}`)}
                  >
                    Просмотр
                  </Button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
};
