/**
 * Manages an explicitly opted-in WebGPU language model with IndexedDB model
 * caching; prompts and generated study help are evaluated locally in-browser.
 */
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MLCEngine } from "@mlc-ai/web-llm";

const LOCAL_MODEL_ID = "Qwen2.5-0.5B-Instruct-q4f16_1-MLC";

type LocalModelStatus = "checking" | "idle" | "unsupported" | "loading" | "ready" | "error";

interface ModelProgress {
  progress: number;
  text: string;
}

export function useLocalLlm() {
  const engineRef = useRef<MLCEngine | null>(null);
  const loadPromiseRef = useRef<Promise<void> | null>(null);
  const generationQueueRef = useRef<Promise<void>>(Promise.resolve());
  const lifecycleRef = useRef(0);
  const mountedRef = useRef(false);
  const [status, setStatus] = useState<LocalModelStatus>("checking");
  const [progress, setProgress] = useState<ModelProgress>({
    progress: 0,
    text: "Waiting for your choice to load the local tutor.",
  });
  const [error, setError] = useState<string | null>(null);
  const [generationBusy, setGenerationBusy] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setStatus(
        typeof navigator !== "undefined" && "gpu" in navigator
          ? "idle"
          : "unsupported"
      );
    });
    return () => {
      active = false;
      mountedRef.current = false;
    };
  }, []);

  const loadModel = useCallback(async () => {
    if (engineRef.current || loadPromiseRef.current) return;
    if (typeof navigator === "undefined" || !("gpu" in navigator)) {
      setStatus("unsupported");
      return;
    }

    setError(null);
    setStatus("loading");
    setProgress({ progress: 0, text: "Preparing the local model download..." });
    const lifecycle = lifecycleRef.current + 1;
    lifecycleRef.current = lifecycle;
    const loadTask = (async () => {
      const webllm = await import("@mlc-ai/web-llm");
      const engine = await webllm.CreateMLCEngine(LOCAL_MODEL_ID, {
        appConfig: {
          ...webllm.prebuiltAppConfig,
          cacheBackend: "indexeddb",
        },
        initProgressCallback: (report) => {
          if (lifecycleRef.current === lifecycle && mountedRef.current) {
            setProgress({
              progress: Math.max(0, Math.min(1, report.progress ?? 0)),
              text: report.text || "Loading model on this device...",
            });
          }
        },
      });
      if (lifecycleRef.current !== lifecycle || !mountedRef.current) {
        await engine.unload();
        return;
      }
      engineRef.current = engine;
      setStatus("ready");
      setProgress({ progress: 1, text: "Local tutor is ready on this device." });
    })();
    loadPromiseRef.current = loadTask;

    try {
      await loadTask;
    } catch (loadError) {
      console.error("Local WebLLM initialization failed:", loadError);
      if (lifecycleRef.current === lifecycle && mountedRef.current) {
        setStatus("error");
        setError(
          loadError instanceof Error
            ? `The on-device tutor could not load: ${loadError.message}`
            : "The on-device tutor could not load. Use the rule-based hint fallback."
        );
      }
    } finally {
      if (loadPromiseRef.current === loadTask) loadPromiseRef.current = null;
    }
  }, []);

  const generate = useCallback(
    (systemPrompt: string, userPrompt: string): Promise<string> => {
      const task = generationQueueRef.current.then(async () => {
        const engine = engineRef.current;
        if (!engine) throw new Error("Load the optional local tutor model first.");
        setGenerationBusy(true);
        setError(null);
        try {
          const response = await engine.chat.completions.create({
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userPrompt.slice(0, 6_000) },
            ],
            temperature: 0.3,
            max_tokens: 180,
          });
          const content = response.choices[0]?.message.content;
          if (typeof content !== "string" || !content.trim()) {
            throw new Error("The local model returned an empty response.");
          }
          return content.trim();
        } catch (generationError) {
          console.error("Local tutor generation failed:", generationError);
          setError(
            generationError instanceof Error
              ? `Local generation failed: ${generationError.message}`
              : "Local generation failed. Use the rule-based fallback."
          );
          throw generationError;
        } finally {
          try {
            await engine.resetChat();
          } catch (resetError) {
            console.error("Could not clear local tutor conversation state:", resetError);
            setError(
              "The local tutor could not clear its temporary conversation state."
            );
          }
          setGenerationBusy(false);
        }
      });
      generationQueueRef.current = task.then(
        () => undefined,
        () => undefined
      );
      return task;
    },
    []
  );

  const clearConversation = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine) return;
    await engine.interruptGenerate();
    await generationQueueRef.current;
    await engine.resetChat();
  }, []);

  const clearCachedModel = useCallback(async () => {
    lifecycleRef.current += 1;
    if (loadPromiseRef.current) {
      await loadPromiseRef.current.catch(() => undefined);
    }
    await clearConversation();
    const engine = engineRef.current;
    engineRef.current = null;
    await engine?.unload();
    const webllm = await import("@mlc-ai/web-llm");
    await webllm.deleteModelAllInfoInCache(LOCAL_MODEL_ID, {
      ...webllm.prebuiltAppConfig,
      cacheBackend: "indexeddb",
    });
    if (mountedRef.current) {
      setStatus(
        typeof navigator !== "undefined" && "gpu" in navigator
          ? "idle"
          : "unsupported"
      );
      setProgress({
        progress: 0,
        text: "Cached model removed from this browser.",
      });
      setError(null);
    }
  }, [clearConversation]);

  useEffect(
    () => () => {
      lifecycleRef.current += 1;
      const engine = engineRef.current;
      engineRef.current = null;
      if (engine) {
        void engine.unload().catch((unloadError: unknown) => {
          console.error("Could not unload the local tutor model:", unloadError);
        });
      }
    },
    []
  );

  return {
    status,
    progress,
    error,
    generationBusy,
    loadModel,
    generate,
    clearConversation,
    clearCachedModel,
  };
}
