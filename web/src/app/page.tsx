'use client';

import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import styles from "./page.module.css";

type CapturedImage = {
  id: string;
  file: File;
  previewUrl: string;
  source: "camera" | "upload";
};

const MAX_FILES = 6;
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
const createId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export default function Home() {
  const [images, setImages] = useState<CapturedImage[]>([]);
  const [notes, setNotes] = useState("");
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const imagesRef = useRef<CapturedImage[]>([]);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    const video = videoRef.current;
    if (video) {
      video.srcObject = null;
    }
    setIsCameraActive(false);
  }, []);

  useEffect(() => {
    imagesRef.current = images;
  }, [images]);

  useEffect(() => {
    return () => {
      stopCamera();
      imagesRef.current.forEach((image) => URL.revokeObjectURL(image.previewUrl));
    };
  }, [stopCamera]);

  const startCamera = useCallback(async () => {
    try {
      if (isCameraActive) {
        return;
      }

      setCameraError(null);
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      });

      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play();
        setIsCameraActive(true);
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Kameran kunde inte startas. Kontrollera att du gett behörighet.";
      setCameraError(message);
    }
  }, [isCameraActive]);

  const handleCapture = useCallback(async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) {
      return;
    }

    if (!isCameraActive) {
      await startCamera();
    }

    if (video.readyState < 2) {
      await new Promise<void>((resolve) => {
        const handler = () => {
          video.removeEventListener("loadeddata", handler);
          resolve();
        };
        video.addEventListener("loadeddata", handler, { once: true });
      });
    }

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setCameraError("Kunde inte fånga bilden. Försök igen.");
      return;
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((value) => resolve(value), "image/jpeg", 0.9),
    );

    if (!blob) {
      setCameraError("Kunde inte skapa bildfilen. Försök igen.");
      return;
    }

    if (blob.size > MAX_FILE_SIZE_BYTES) {
      setCameraError("Bilden är för stor. Försök igen med en lägre upplösning.");
      return;
    }

    const fileName = `kamera-${new Date().toISOString().replace(/[:.]/g, "-")}.jpg`;
    const file = new File([blob], fileName, { type: blob.type });
    const previewUrl = URL.createObjectURL(blob);

    setCameraError(null);
    setImages((prev) => {
      if (prev.length >= MAX_FILES) {
        URL.revokeObjectURL(previewUrl);
        setError(`Maximalt ${MAX_FILES} bilder kan laddas upp samtidigt.`);
        return prev;
      }
      setError(null);
      return [
        ...prev,
        {
          id: createId(),
          file,
          previewUrl,
          source: "camera",
        },
      ];
    });
  }, [isCameraActive, startCamera]);

  const handleUpload = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) {
      return;
    }

    const newEntries: CapturedImage[] = [];
    for (const file of Array.from(files)) {
      if (!file.type.startsWith("image/")) {
        setError("Endast bildfiler stöds.");
        continue;
      }
      if (file.size > MAX_FILE_SIZE_BYTES) {
        setError("Varje bild måste vara mindre än 10 MB.");
        continue;
      }
      const previewUrl = URL.createObjectURL(file);
      newEntries.push({
        id: createId(),
        file,
        previewUrl,
        source: "upload",
      });
    }

    setImages((prev) => {
      const combined = [...prev, ...newEntries];
      if (combined.length > MAX_FILES) {
        const allowed = combined.slice(0, MAX_FILES);
        combined.slice(MAX_FILES).forEach((entry) => URL.revokeObjectURL(entry.previewUrl));
        setError(`Maximalt ${MAX_FILES} bilder kan laddas upp samtidigt.`);
        return allowed;
      }
      setError(null);
      return combined;
    });

    event.target.value = "";
  }, []);

  const handleRemove = useCallback((id: string) => {
    setImages((prev) => {
      const entry = prev.find((item) => item.id === id);
      if (entry) {
        URL.revokeObjectURL(entry.previewUrl);
      }
      return prev.filter((item) => item.id !== id);
    });
  }, []);

  const handleClearAll = useCallback(() => {
    setImages((prev) => {
      prev.forEach((item) => URL.revokeObjectURL(item.previewUrl));
      return [];
    });
  }, []);

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (isSubmitting) {
        return;
      }
      if (images.length === 0) {
        setError("Lägg till minst en bild innan du skickar in.");
        return;
      }

      setIsSubmitting(true);
      setError(null);
      setResult(null);

      try {
        const formData = new FormData();
        images.forEach((image) => {
          formData.append("images", image.file, image.file.name);
        });
        formData.append("notes", notes);

        const response = await fetch("/api/analyze", {
          method: "POST",
          body: formData,
        });

        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          const message = typeof body.error === "string" ? body.error : "Kunde inte analysera bilderna.";
          throw new Error(message);
        }

        const payload = (await response.json()) as { result?: string };
        if (payload.result) {
          setResult(payload.result);
        } else {
          setResult("Analysen lyckades men inget svar returnerades.");
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : "Ett oväntat fel inträffade.";
        setError(message);
      } finally {
        setIsSubmitting(false);
      }
    },
    [images, isSubmitting, notes],
  );

  const promptSummary = useMemo(
    () =>
      "Bilderna analyseras med en fördefinierad prompt som fokuserar på att upptäcka viktiga detaljer, risker och rekommendationer.",
    [],
  );

  return (
    <div className={styles.page}>
      <main className={styles.main}>
        <header className={styles.header}>
          <h1>Visuell AI-analys</h1>
          <p>{promptSummary}</p>
        </header>

        <section className={styles.panel}>
          <h2>Lägg till bilder</h2>
          <p className={styles.muted}>
            Fota direkt med kameran eller ladda upp från din enhet. Upp till {MAX_FILES} bilder kan analyseras
            samtidigt.
          </p>
          <div className={styles.actions}>
            <button className={styles.button} type="button" onClick={startCamera} disabled={isCameraActive}>
              {isCameraActive ? "Kamera aktiv" : "Starta kamera"}
            </button>
            <button className={styles.button} type="button" onClick={handleCapture} disabled={!isCameraActive}>
              Ta foto
            </button>
            <label className={styles.upload}>
              <input type="file" accept="image/*" multiple onChange={handleUpload} />
              <span>Välj bilder</span>
            </label>
            <button
              className={styles.buttonSecondary}
              type="button"
              onClick={() => {
                stopCamera();
                handleClearAll();
              }}
              disabled={images.length === 0 && !isCameraActive}
            >
              Rensa
            </button>
          </div>
          {cameraError ? <p className={styles.error}>{cameraError}</p> : null}
          <div className={styles.cameraPreview}>
            <video ref={videoRef} className={styles.video} playsInline />
            <canvas ref={canvasRef} className={styles.hiddenCanvas} />
          </div>
        </section>

        <section className={styles.panel}>
          <h2>Valda bilder</h2>
          {images.length === 0 ? (
            <p className={styles.muted}>Inga bilder ännu.</p>
          ) : (
            <div className={styles.gallery}>
              {images.map((image) => (
                <div key={image.id} className={styles.thumbnail}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={image.previewUrl} alt="Vald bild" />
                  <div className={styles.thumbnailMeta}>
                    <span>{image.source === "camera" ? "Kamera" : "Uppladdad"}</span>
                    <button type="button" onClick={() => handleRemove(image.id)}>
                      Ta bort
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <form className={styles.panel} onSubmit={handleSubmit}>
          <h2>Tilläggsinstruktioner</h2>
          <p className={styles.muted}>
            Skriv ett kort meddelande om vad du vill att AI:n ska fokusera på. Lämnas tomt om du inte vill lägga till
            något.
          </p>
          <textarea
            className={styles.textarea}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Exempel: Identifiera säkerhetsrisker i byggmiljön."
            rows={5}
          />
          <button className={styles.primaryButton} type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Analyserar..." : "Skicka till AI"}
          </button>
        </form>

        {error ? (
          <section className={styles.panel}>
            <h2>Felmeddelande</h2>
            <p className={styles.error}>{error}</p>
          </section>
        ) : null}

        {result ? (
          <section className={styles.panel}>
            <h2>Resultat</h2>
            <pre className={styles.result}>{result}</pre>
          </section>
        ) : null}
      </main>
    </div>
  );
}
