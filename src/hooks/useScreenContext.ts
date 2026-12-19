/**
 * Captures a user-selected screen stream and runs periodic OCR in a same-origin
 * Tesseract worker; frames and extracted text remain in local browser memory.
 */
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type Tesseract from "tesseract.js";
import { isNewProblemText, normalizeScreenText } from "@/lib/screenText";

const OCR_INTERVAL_MS = 5_000;
const MAX_OCR_FRAME_WIDTH = 960;

type ScreenOcrStatus = "idle" | "loading" | "ready" | "processing" | "error";

export function useScreenContext() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const workerRef = useRef<Tesseract.Worker | null>(null);
  const intervalRef = useRef<number | null>(null);
  const requestIdRef = useRef(0);
  const processingRef = useRef(false);
  const anchorTextRef = useRef("");
  const stuckSinceRef = useRef(0);
  const [isSharing, setIsSharing] = useState(false);
  const [status, setStatus] = useState<ScreenOcrStatus>("idle");
  const [progress, setProgress] = useState(0);
  const [screenText, setScreenText] = useState("");
  const [textVersion, setTextVersion] = useState(0);
  const [stuckSeconds, setStuckSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const stopScreenShare = useCallback(() => {
    requestIdRef.current += 1;
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    const worker = workerRef.current;
    workerRef.current = null;
    if (worker) {
      void worker.terminate().catch((workerError: unknown) => {
        console.error("Could not terminate the local OCR worker:", workerError);
      });
    }
    const stream = streamRef.current;
    streamRef.current = null;
    stream?.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });
    const video = videoRef.current;
    if (video) video.srcObject = null;
    processingRef.current = false;
    anchorTextRef.current = "";
    stuckSinceRef.current = 0;
    setScreenText("");
    setTextVersion(0);
    setStuckSeconds(0);
    setIsSharing(false);
    setStatus("idle");
    setProgress(0);
  }, []);

  const clearScreenContext = useCallback(() => {
    stopScreenShare();
    setError(null);
  }, [stopScreenShare]);

  const startScreenShare = useCallback(async () => {
    if (streamRef.current) return;
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setError(
        "Screen sharing is unavailable in this browser. Use a current browser on HTTPS or localhost."
      );
      setStatus("error");
      return;
    }

    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setError(null);
    setProgress(0);
    setStatus("loading");

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      if (requestIdRef.current !== requestId) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      setIsSharing(true);
      stream.getVideoTracks().forEach((track) => {
        track.onended = () => stopScreenShare();
      });
      const video = videoRef.current;
      if (!video) throw new Error("The screen preview is not ready.");
      video.srcObject = stream;
      await video.play();
      if (requestIdRef.current !== requestId) return;

      const { createWorker } = await import("tesseract.js");
      const worker = await createWorker("eng", 1, {
        workerPath: "/tesseract/worker.min.js",
        corePath: "/tesseract",
        langPath: "/tesseract/lang",
        gzip: true,
        logger: (message) => {
          if (
            requestIdRef.current === requestId &&
            message.status === "recognizing text"
          ) {
            setProgress(Math.max(0, Math.min(1, message.progress ?? 0)));
          }
        },
      });
      if (requestIdRef.current !== requestId) {
        await worker.terminate();
        return;
      }

      workerRef.current = worker;
      setStatus("ready");

      const recognizeCurrentFrame = async () => {
        const activeWorker = workerRef.current;
        const activeVideo = videoRef.current;
        if (
          requestIdRef.current !== requestId ||
          processingRef.current ||
          !activeWorker ||
          !activeVideo ||
          activeVideo.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
          activeVideo.videoWidth <= 0 ||
          activeVideo.videoHeight <= 0
        ) {
          return;
        }

        processingRef.current = true;
        setStatus("processing");
        setProgress(0);
        try {
          const scale = Math.min(1, MAX_OCR_FRAME_WIDTH / activeVideo.videoWidth);
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(activeVideo.videoWidth * scale));
          canvas.height = Math.max(1, Math.round(activeVideo.videoHeight * scale));
          const context = canvas.getContext("2d", { willReadFrequently: true });
          if (!context) throw new Error("Could not prepare a local OCR frame.");
          context.drawImage(activeVideo, 0, 0, canvas.width, canvas.height);
          const result = await activeWorker.recognize(canvas);
          if (requestIdRef.current !== requestId) return;

          const text = result.data.text.trim();
          if (normalizeScreenText(text)) {
            if (isNewProblemText(anchorTextRef.current, text)) {
              anchorTextRef.current = text;
              stuckSinceRef.current = Date.now();
              setTextVersion((version) => version + 1);
            }
            setScreenText(text);
            setError(null);
          } else if (!anchorTextRef.current) {
            setError(
              "No readable text yet. Share the homework tab, keep it visible, and improve text size or contrast if needed."
            );
          }
          setStatus("ready");
          setProgress(1);
        } catch (ocrError) {
          if (requestIdRef.current !== requestId) return;
          console.error("Local screen OCR failed:", ocrError);
          setError(
            "Local OCR could not read this frame. Sharing is still active; try a clear, visible tab or stop and restart sharing."
          );
          setStatus("error");
        } finally {
          processingRef.current = false;
        }
      };

      void recognizeCurrentFrame();
      intervalRef.current = window.setInterval(
        () => void recognizeCurrentFrame(),
        OCR_INTERVAL_MS
      );
    } catch (captureError) {
      if (requestIdRef.current !== requestId) return;
      stopScreenShare();
      const denied =
        captureError instanceof DOMException &&
        (captureError.name === "NotAllowedError" ||
          captureError.name === "AbortError");
      const message = denied
        ? "Screen sharing was not started. Choose a tab or window and allow sharing to continue."
        : captureError instanceof Error
          ? `Could not start local screen reading: ${captureError.message}`
          : "Could not start local screen reading. Check browser screen-share permissions and retry.";
      setError(message);
      setStatus("error");
    }
  }, [stopScreenShare]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setStuckSeconds(
        stuckSinceRef.current > 0
          ? Math.floor((Date.now() - stuckSinceRef.current) / 1_000)
          : 0
      );
    }, 1_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => () => stopScreenShare(), [stopScreenShare]);

  return {
    videoRef,
    isSharing,
    status,
    progress,
    screenText,
    textVersion,
    stuckSeconds,
    error,
    startScreenShare,
    stopScreenShare,
    clearScreenContext,
  };
}
