"use client";

import { useState, useEffect, useRef } from "react";
import {
  Mic,
  MicOff,
  LogOut,
  MessageSquare,
  Bot,
  User,
  Sparkles,
} from "lucide-react";

export default function Home() {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [email, setEmail] = useState("dubu@example.com");
  const [password, setPassword] = useState("dubu1234");
  const [user, setUser] = useState<any>(null);
  const [token, setToken] = useState("");

  const [selectedModel, setSelectedModel] = useState("gpt-realtime-2");
  const [isConnecting, setIsConnecting] = useState(false);
  const [isConnected, setIsConnected] = useState(false);

  // "idle" | "user_speaking" | "ai_speaking"
  const [currentTurn, setCurrentTurn] = useState<
    "idle" | "user_speaking" | "ai_speaking"
  >("idle");
  const [chatLogs, setChatLogs] = useState<
    Array<{ speaker: "user" | "ai"; text: string; timestamp: string }>
  >([]);

  // 웹소켓 및 오디오 스트리밍 관련 Ref 기재
  const socketRef = useRef<WebSocket | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  // 새로고침 로그인 유지
  useEffect(() => {
    const savedUser = localStorage.getItem("dubu_user");
    const savedToken = localStorage.getItem("dubu_token");
    if (savedUser && savedToken) {
      setUser(JSON.parse(savedUser));
      setToken(savedToken);
      setIsLoggedIn(true);
      fetchPastLogs(savedToken);
    }
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();

    try {
      const res = await fetch("http://localhost:8080/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();

      if (data.success) {
        setUser(data.user);
        setToken(data.token);
        setIsLoggedIn(true);
        localStorage.setItem("dubu_user", JSON.stringify(data.user));
        localStorage.setItem("dubu_token", data.token);
        fetchPastLogs(data.token);
      } else {
        alert(data.message || "로그인 실패");
      }
    } catch (err) {
      alert("백엔드 서버가 켜져 있는지 확인해 주세요!");
    }
  };

  const fetchPastLogs = async (authToken: string) => {
    try {
      const res = await fetch("http://localhost:8080/api/logs", {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await res.json();
      if (data.success && data.logs) setChatLogs(data.logs);
    } catch (err) {
      console.error("로그 조회 실패:", err);
    }
  };

  const handleLogout = () => {
    stopAudioStreaming();
    if (socketRef.current) {
      socketRef.current.close();
      socketRef.current = null;
    }

    setIsLoggedIn(false);
    setUser(null);
    setToken("");
    setChatLogs([]);
    setIsConnected(false);
    localStorage.removeItem("dubu_user");
    localStorage.removeItem("dubu_token");
  };

  const startAudioStreaming = async (ws: WebSocket) => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, sampleRate: 16000 },
      });
      mediaStreamRef.current = stream;

      const audioContext = new AudioContext({ sampleRate: 16000 });
      audioContextRef.current = audioContext;

      const source = audioContext.createMediaStreamSource(stream);

      // 파일 내에서 AudioWorklet 프로세서를 인라인 Blob으로 동적 주입.
      const workletCode = `
      class PCMProcessor extends AudioWorkletProcessor {
        process(inputs, outputs, parameters) {
          const input = inputs[0];
          if (input && input[0]) {
            // 메인 UI 스레드가 아닌 별도 오디오 워커 스레드에서 오디오 청크를 메인으로 패싱
            this.port.postMessage(input[0]);
          }
          return true;
        }
      }
      registerProcessor('pcm-processor', PCMProcessor);
    `;

      const blob = new Blob([workletCode], { type: "text/javascript" });
      const blobUrl = URL.createObjectURL(blob);

      // 오디오 워크릿 모듈 등록
      await audioContext.audioWorklet.addModule(blobUrl);
      URL.revokeObjectURL(blobUrl); // 사용한 URL 자원은 즉시 해제

      const workletNode = new AudioWorkletNode(audioContext, "pcm-processor");

      workletNode.port.onmessage = (e) => {
        if (ws.readyState !== WebSocket.OPEN) return;

        const inputData = e.data;
        const pcmBuffer = new Int16Array(inputData.length);

        for (let i = 0; i < inputData.length; i++) {
          const s = Math.max(-1, Math.min(1, inputData[i]));
          pcmBuffer[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }

        ws.send(pcmBuffer.buffer);
      };

      source.connect(workletNode);
      workletNode.connect(audioContext.destination);
    } catch (err) {
      alert("마이크 권한이 필요하거나 오디오 컨텍스트 초기화에 실패했습니다.");
    }
  };

  const playAudioChunk = async (base64Audio: string) => {
    if (!audioContextRef.current) return;

    const binaryString = window.atob(base64Audio);
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = binaryString.charCodeAt(i);

    const pcm16 = new Int16Array(bytes.buffer);
    const float32 = new Float32Array(pcm16.length);
    for (let i = 0; i < pcm16.length; i++) {
      float32[i] = pcm16[i] / 32768.0;
    }

    const ctx = audioContextRef.current;
    const audioBuffer = ctx.createBuffer(1, float32.length, 16000);
    audioBuffer.getChannelData(0).set(float32);

    const bufferSource = ctx.createBufferSource();
    bufferSource.buffer = audioBuffer;
    bufferSource.connect(ctx.destination);
    bufferSource.start();
  };

  const stopAudioStreaming = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (audioContextRef.current) {
      if (audioContextRef.current.state !== "closed") {
        audioContextRef.current.close().catch(() => {});
      }

      audioContextRef.current = null;
    }
    setCurrentTurn("idle");
  };

  const toggleConnection = () => {
    if (isConnected) {
      stopAudioStreaming();
      if (socketRef.current) socketRef.current.close();
      return;
    }

    setIsConnecting(true);

    const wsUrl = `ws://localhost:8080/ws/voice?userId=${user?.id || "guest"}&model=${selectedModel}`;
    const ws = new WebSocket(wsUrl);
    socketRef.current = ws;

    ws.onopen = () => {
      setIsConnected(true);
      setIsConnecting(false);
      setCurrentTurn("idle");
      startAudioStreaming(ws);
    };

    ws.onmessage = (event) => {
      try {
        const response = JSON.parse(event.data);

        if (response.type === "input_audio_buffer.speech_started") {
          setCurrentTurn("user_speaking");
        }

        if (response.type === "response.done") {
          setCurrentTurn("idle");
          fetchPastLogs(token);
        }

        if (
          response.type ===
          "conversation.item.input_audio_transcription.completed"
        ) {
          fetchPastLogs(token);
        }
      } catch (err) {
        // 바이너리 오디오 데이터 처리 예외
      }
    };

    ws.onclose = () => {
      stopAudioStreaming();
      setIsConnected(false);
      setIsConnecting(false);
    };
  };

  if (!isLoggedIn) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-xl border border-slate-100">
          <div className="mb-6 text-center">
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-600 text-white mb-3 shadow-md">
              <Sparkles className="h-6 w-6" />
            </div>
            <h2 className="text-2xl font-bold text-slate-900">
              두부 AI 에이전트 로그인
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              인재 영입 과제 전형 테스트 계정
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700">
                이메일 주소
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
                required
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">
                비밀번호
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
                required
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-indigo-600 py-2.5 font-semibold text-white transition hover:bg-indigo-700 shadow-lg shadow-indigo-100"
            >
              로그인 후 과제 시작
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <header className="flex h-16 items-center justify-between border-b border-slate-200 bg-white px-6 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex h-3 w-3 rounded-full bg-emerald-500 animate-pulse" />
          <h1 className="text-lg font-bold text-slate-800">Dubu Voice Agent</h1>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
            {user?.name} 엔지니어
          </span>
        </div>
        <button
          onClick={handleLogout}
          className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50"
        >
          <LogOut className="h-4 w-4" /> 로그아웃
        </button>
      </header>

      <main className="flex flex-1 flex-col md:flex-row p-6 gap-6 max-w-7xl w-full mx-auto">
        <section className="flex flex-1 flex-col gap-6 md:w-1/2">
          <div className="rounded-2xl bg-white p-6 shadow-sm border border-slate-200/80">
            <h3 className="text-base font-bold mb-4 text-slate-800">
              1. 에이전트 설정
            </h3>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-600 mb-1">
                  LLM 모델 선택
                </label>
                <select
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800 focus:border-indigo-500 focus:outline-none"
                  disabled={isConnected}
                >
                  <option value="gpt-realtime-2">gpt-realtime-2 (기본)</option>
                  <option value="gpt-realtime">gpt-realtime (경량화)</option>
                </select>
                {isConnected && (
                  <p className="text-xs text-amber-600 mt-1">
                    ※ 모델을 변경하려면 먼저 연결을 종료하세요.
                  </p>
                )}
              </div>

              <button
                onClick={toggleConnection}
                disabled={isConnecting}
                className={`w-full rounded-xl py-3 font-bold text-white transition shadow-md ${isConnected ? "bg-rose-500 hover:bg-rose-600 shadow-rose-100" : "bg-indigo-600 hover:bg-indigo-700 shadow-indigo-100"}`}
              >
                {isConnecting
                  ? "연결 중..."
                  : isConnected
                    ? "AI 소켓 연결 종료"
                    : "AI 음성 에이전트 연결하기"}
              </button>
            </div>
          </div>

          <div className="flex-1 rounded-2xl bg-white p-6 shadow-sm border border-slate-200/80 flex flex-col items-center justify-center text-center">
            <h3 className="text-base font-bold text-slate-800 self-start mb-6">
              2. 실시간 발화 차례 (Turn)
            </h3>

            <div className="relative flex items-center justify-center my-auto">
              <div
                className={`absolute h-36 w-36 rounded-full opacity-20 animate-ping duration-1000 ${currentTurn === "user_speaking" ? "bg-indigo-500" : currentTurn === "ai_speaking" ? "bg-emerald-500" : "bg-transparent"}`}
              />

              <div
                className={`flex h-28 w-28 items-center justify-center rounded-full shadow-lg transition-all duration-300 ${currentTurn === "user_speaking" ? "bg-indigo-600 text-white scale-110" : currentTurn === "ai_speaking" ? "bg-emerald-600 text-white scale-110" : "bg-slate-100 text-slate-400"}`}
              >
                {currentTurn === "user_speaking" ? (
                  <Mic className="h-10 w-10" />
                ) : currentTurn === "ai_speaking" ? (
                  <Bot className="h-10 w-10" />
                ) : (
                  <MicOff className="h-10 w-10" />
                )}
              </div>
            </div>

            <div className="mt-6">
              <span
                className={`inline-flex rounded-full px-4 py-1 text-sm font-bold shadow-sm ${currentTurn === "user_speaking" ? "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-600/20" : currentTurn === "ai_speaking" ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20" : "bg-slate-100 text-slate-500"}`}
              >
                {currentTurn === "user_speaking"
                  ? "🎤 유저가 말씀 중입니다"
                  : currentTurn === "ai_speaking"
                    ? "🤖 AI가 대답 중입니다"
                    : "대기 중 (먼저 말을 걸어보세요)"}
              </span>
            </div>
          </div>
        </section>

        <section className="flex flex-1 flex-col rounded-2xl bg-white p-6 shadow-sm border border-slate-200/80 md:w-1/2 min-h-112.5">
          <h3 className="text-base font-bold mb-4 text-slate-800 flex items-center gap-2 border-b pb-3 border-slate-100">
            <MessageSquare className="h-5 w-5 text-indigo-500" /> 대화 로그
            아카이브 (실시간 연동)
          </h3>

          <div className="flex-1 overflow-y-auto space-y-3 pr-2 max-h-125">
            {chatLogs.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-slate-400 my-auto">
                <MessageSquare className="h-8 w-8 mb-2 stroke-1" />
                <p className="text-sm">기록된 대화 로그가 없습니다.</p>
              </div>
            ) : (
              chatLogs.map((log, idx) => (
                <div
                  key={idx}
                  className={`flex gap-3 max-w-[85%] ${log.speaker === "user" ? "ml-auto flex-row-reverse" : "mr-auto"}`}
                >
                  <div
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs ${log.speaker === "user" ? "bg-indigo-100 text-indigo-700" : "bg-emerald-100 text-emerald-700"}`}
                  >
                    {log.speaker === "user" ? (
                      <User className="h-3.5 w-3.5" />
                    ) : (
                      <Bot className="h-3.5 w-3.5" />
                    )}
                  </div>
                  <div>
                    <div
                      className={`rounded-xl px-3.5 py-2 text-sm shadow-sm ${log.speaker === "user" ? "bg-indigo-600 text-white rounded-tr-none" : "bg-slate-100 text-slate-800 rounded-tl-none"}`}
                    >
                      {log.text}
                    </div>
                    <span className="text-[10px] text-slate-400 mt-1 block px-1">
                      {new Date(log.timestamp).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
