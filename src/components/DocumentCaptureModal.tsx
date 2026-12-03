import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Camera, FileText, FileUp, Loader2, RefreshCw, Sparkles, Upload, X } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import {
  extractDocumentDetails,
  resolveSupportedMimeType,
  type DocumentExtractionMode,
  type ExtractedDocumentResult,
} from '../services/documentExtractor';

interface DocumentCaptureModalProps {
  open: boolean;
  mode: DocumentExtractionMode;
  title: string;
  subtitle: string;
  onClose: () => void;
  onExtracted: (result: ExtractedDocumentResult, file: File) => void;
}

export function DocumentCaptureModal({
  open,
  mode,
  title,
  subtitle,
  onClose,
  onExtracted,
}: DocumentCaptureModalProps) {
  const { items, suppliers, pushToast } = useApp();

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoadError, setPreviewLoadError] = useState(false);
  const [isPdfFile, setIsPdfFile] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
    setCameraActive(false);
  };

  useEffect(() => {
    if (!open) {
      stopCamera();
      setSelectedFile(null);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setPreviewLoadError(false);
      setIsPdfFile(false);
      setCameraError(null);
      setExtractError(null);
      setExtracting(false);
      setIsDragging(false);
    }
  }, [open]);

  useEffect(() => {
    if (cameraActive && videoRef.current && streamRef.current) {
      const video = videoRef.current;
      video.srcObject = streamRef.current;
      void video.play().catch(() => {
        // Browsers with strict autoplay still unlock once playsInline + muted are set
      });
    }
  }, [cameraActive]);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  if (!open) return null;

  const handleSelectFile = (file: File | null) => {
    if (!file) return;
    stopCamera();
    setCameraError(null);
    setExtractError(null);
    setPreviewLoadError(false);

    try {
      const mime = resolveSupportedMimeType(file);
      const isPdf = mime === 'application/pdf';
      setIsPdfFile(isPdf);
      setSelectedFile(file);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return !isPdf ? URL.createObjectURL(file) : null;
      });
    } catch (err) {
      setSelectedFile(null);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setIsPdfFile(false);
      setExtractError(err instanceof Error ? err.message : 'Unsupported file selected.');
    }
  };

  const startLiveCamera = async () => {
    setCameraError(null);
    setExtractError(null);
    setCameraReady(false);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Live camera preview is not supported in this browser. Use "Device Camera Shot" instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? `Camera access unavailable (${err.message}). Please upload an image or use Device Camera Shot below.`
          : 'Camera access denied or unavailable.'
      );
    }
  };

  const capturePhotoFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setCameraError('Camera stream is still warming up. Wait a second and tap Capture Photo again.');
      return;
    }

    const maxEdge = Math.max(video.videoWidth, video.videoHeight);
    const scale = maxEdge > 2048 ? 2048 / maxEdge : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setCameraError('Could not access image canvas. Please upload a photo instead.');
      return;
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setCameraError('Failed to capture camera frame. Please try again or upload a file.');
          return;
        }
        const captured = new File([blob], `${mode}_${Date.now()}.jpg`, { type: 'image/jpeg' });
        handleSelectFile(captured);
      },
      'image/jpeg',
      0.9
    );
  };

  const handleExtract = async () => {
    if (!selectedFile) return;
    setExtracting(true);
    setExtractError(null);
    try {
      const result = await extractDocumentDetails({
        file: selectedFile,
        mode,
        items,
        suppliers,
      });
      if (result.items.length === 0) {
        pushToast({
          title: 'No line items detected',
          description: 'Please upload a clearer photo or PDF where item names and quantities are readable.',
          variant: 'warning',
        });
      } else {
        pushToast({
          title: `Extracted ${result.items.length} item${result.items.length === 1 ? '' : 's'}`,
          description: 'Review the auto-filled details and make any adjustments before saving.',
          variant: 'success',
        });
      }
      onExtracted(result, selectedFile);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not read document details.';
      setExtractError(msg);
      pushToast({
        title: 'Extraction failed',
        description: msg,
        variant: 'error',
      });
    } finally {
      setExtracting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 overflow-y-auto">
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5 my-8">
        <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              {title}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Action Selector Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <button
            type="button"
            onClick={() => void startLiveCamera()}
            className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-amber-500 font-medium text-slate-800 dark:text-slate-200"
          >
            <Camera className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            Live Camera Capture
          </button>

          <label className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-amber-500 font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
            <Camera className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            Device Camera Shot
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => {
                handleSelectFile(e.target.files?.[0] || null);
                e.currentTarget.value = '';
              }}
              className="hidden"
            />
          </label>

          <label className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-amber-500 font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
            <Upload className="w-4 h-4 text-slate-600 dark:text-slate-300" />
            Upload Bill / PDF
            <input
              type="file"
              accept="image/*,application/pdf,.pdf"
              onChange={(e) => {
                handleSelectFile(e.target.files?.[0] || null);
                e.currentTarget.value = '';
              }}
              className="hidden"
            />
          </label>
        </div>

        {cameraError && (
          <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300">
            {cameraError}
          </div>
        )}

        {/* Live Camera Viewfinder */}
        {cameraActive && (
          <div className="space-y-3">
            <div className="relative bg-slate-950 rounded-xl overflow-hidden border border-slate-800 aspect-[4/3] flex items-center justify-center">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                onLoadedMetadata={() => setCameraReady(true)}
                onCanPlay={() => setCameraReady(true)}
                className="w-full h-full object-contain"
              />
              {!cameraReady && (
                <div className="absolute inset-0 flex items-center justify-center bg-slate-950/70 text-xs text-slate-200 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Starting camera...
                </div>
              )}
            </div>
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={stopCamera}
                className="px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
              >
                Cancel Camera
              </button>
              <button
                type="button"
                disabled={!cameraReady}
                onClick={capturePhotoFrame}
                className="inline-flex items-center gap-2 px-5 py-2 text-xs font-medium rounded-lg bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-50"
              >
                <Camera className="w-4 h-4" />
                Capture Photo
              </button>
            </div>
          </div>
        )}

        {/* File Preview */}
        {!cameraActive && selectedFile && (
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-3 bg-slate-50 dark:bg-slate-800/50 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="w-4 h-4 text-amber-600 shrink-0" />
                <span className="font-medium truncate text-slate-900 dark:text-slate-100">{selectedFile.name}</span>
                <span className="font-mono tabular-nums text-slate-500 shrink-0">
                  ({(selectedFile.size / 1024).toFixed(0)} KB)
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedFile(null);
                  setPreviewUrl((prev) => {
                    if (prev) URL.revokeObjectURL(prev);
                    return null;
                  });
                  setPreviewLoadError(false);
                  setIsPdfFile(false);
                  setExtractError(null);
                }}
                className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Change
              </button>
            </div>

            {previewUrl && !previewLoadError ? (
              <div className="max-h-72 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 flex items-center justify-center">
                <img
                  src={previewUrl}
                  alt="Captured document preview"
                  onError={() => setPreviewLoadError(true)}
                  className="max-h-72 w-auto object-contain"
                />
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                {isPdfFile
                  ? 'PDF document ready for automatic line-item extraction.'
                  : 'Image file ready for extraction (inline preview unsupported by this browser).'}
              </div>
            )}
          </div>
        )}

        {/* Empty Drop Zone */}
        {!cameraActive && !selectedFile && (
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const dropped = e.dataTransfer.files?.[0] || null;
              handleSelectFile(dropped);
            }}
            className={`flex flex-col items-center justify-center gap-2 py-10 px-4 border-2 border-dashed rounded-xl cursor-pointer text-center transition-colors ${
              isDragging
                ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-950/20'
                : 'border-slate-300 dark:border-slate-700 hover:border-amber-500 bg-slate-50/70 dark:bg-slate-800/30'
            }`}
          >
            <FileUp className="w-7 h-7 text-slate-400" />
            <div className="text-xs">
              <p className="font-medium text-slate-800 dark:text-slate-200">
                Choose or drop an invoice image, delivery challan photo, or PDF
              </p>
              <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                Supports JPG, PNG, WEBP, HEIC, or PDF up to 10 MB
              </p>
            </div>
            <input
              type="file"
              accept="image/*,application/pdf,.pdf"
              onChange={(e) => {
                handleSelectFile(e.target.files?.[0] || null);
                e.currentTarget.value = '';
              }}
              className="hidden"
            />
          </label>
        )}

        {extractError && (
          <div className="flex items-start gap-2.5 p-3 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/35 text-xs text-red-800 dark:text-red-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{extractError}</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 font-medium text-slate-700 dark:text-slate-300"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!selectedFile || extracting}
            onClick={() => void handleExtract()}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-slate-900 dark:bg-amber-600 text-white font-medium hover:opacity-90 disabled:opacity-50"
          >
            {extracting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Reading Document...
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                Extract &amp; Auto-Fill
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
