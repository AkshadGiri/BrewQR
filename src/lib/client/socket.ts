"use client";
import { useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";

let socket: Socket | null = null;
function getSocket() {
  if (!socket) socket = io({ path: "/socket.io", transports: ["websocket", "polling"], withCredentials: true });
  return socket;
}

/** Subscribe to realtime events. Falls back gracefully if the socket server is not running. */
export function useRealtime(handlers: Record<string, (payload: any) => void>, opts: { joinOrder?: string } = {}) {
  const ref = useRef(handlers);
  ref.current = handlers;
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    const s = getSocket();
    const onConnect = () => {
      setConnected(true);
      if (opts.joinOrder) s.emit("order:join", opts.joinOrder);
    };
    const onDisconnect = () => setConnected(false);
    s.on("connect", onConnect);
    s.on("disconnect", onDisconnect);
    if (s.connected) onConnect();
    const names = Object.keys(ref.current);
    const wrapped = names.map((n) => [n, (p: unknown) => ref.current[n]?.(p)] as const);
    wrapped.forEach(([n, fn]) => s.on(n, fn));
    return () => {
      s.off("connect", onConnect);
      s.off("disconnect", onDisconnect);
      wrapped.forEach(([n, fn]) => s.off(n, fn));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opts.joinOrder, Object.keys(handlers).join("|")]);
  return connected;
}

/** Reconnect socket after login/logout so the server re-reads the session cookie. */
export function resetSocket() {
  socket?.disconnect();
  socket = null;
}
