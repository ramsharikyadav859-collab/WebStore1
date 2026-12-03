import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Contrast,
  Download,
  FileSpreadsheet,
  FileText,
  FileUp,
  Loader2,
  Plus,
  RotateCw,
  Sparkles,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import {
  extractDocumentDetails,
  renderTransformedImageBlob,
  resolveSupportedMimeType,
  type DocumentExtractionMode,
  type ExtractedDocumentResult,
  type ExtractionSpeedProfile,
} from '../services/documentExtractor';
import {
  downloadBillChallanExcelTemplate,
  isExcelSpreadsheetFile,
  parseExcelDocument,
} from '../services/excelDocumentParser';

interface DocumentCaptureModalProps {
  open: boolean;
  mode: DocumentExtractionMode;
  title: string;
  subtitle: string;
  onClose: () => void;
  onExtracted: (result: ExtractedDocumentResult, file: File) => void;
}

interface CapturePageItem {
  id: string;
  file: File;
  isPdf: boolean;
  isHeic: boolean;
  isExcel: boolean;
  previewUrl: string | null;
  previewError: boolean;
  rotationDeg: 0 | 90 | 180 | 270;
  scanEnhance: boolean;
}

const MAX_PAGES = 6;

const SPEED_OPTIONS: Array<{
  id: ExtractionSpeedProfile;
  label: string;
  hint: string;
}> = [
  { id: 'fast', label: 'Turbo', hint: 'Instant printed bills' },
  { id: 'balanced', label: 'Smart Fast', hint: 'Bills, PDFs & handwriting' },
  { id: 'deep', label: 'Deep Scan', hint: 'Faint receipts & dense tables' },
];

export function DocumentCaptureModal({
  open,
  mode,
  title,
  subtitle,
  onClose,
  onExtracted,
}: DocumentCaptureModalProps) {
  const { items, suppliers, pushToast } = useApp();

  const [pages, setPages] = useState<CapturePageItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [speedProfile, setSpeedProfile] = useState<ExtractionSpeedProfile>('balanced');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pagesRef = useRef<CapturePageItem[]>([]);

  pagesRef.current = pages;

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

  const revokeAllPreviews = (list: CapturePageItem[]) => {
    list.forEach((p) => {
      if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
    });
  };

  useEffect(() => {
    if (!open) {
      stopCamera();
      revokeAllPreviews(pagesRef.current);
      setPages([]);
      setActiveIndex(0);
      setCameraError(null);
      setExtractError(null);
      setExtracting(false);
      setElapsedSec(0);
      setIsDragging(false);
    }
  }, [open]);

  useEffect(() => {
    if (cameraActive && videoRef.current && streamRef.current) {
      const video = videoRef.current;
      video.srcObject = streamRef.current;
      void video.play().catch(() => {
        // playsInline + muted unlocks autoplay cleanly
      });
    }
  }, [cameraActive]);

  useEffect(() => {
    if (!extracting) {
      setElapsedSec(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec((Date.now() - startedAt) / 1000);
    }, 100);
    return () => window.clearInterval(timer);
  }, [extracting]);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
      revokeAllPreviews(pagesRef.current);
    };
  }, []);

  if (!open) return null;

  const activePage = pages[activeIndex] || pages[0] || null;

  const addFiles = (fileList: FileList | File[] | null) => {
    if (!fileList) return;
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    stopCamera();
    setCameraError(null);
    setExtractError(null);

    const remainingSlots = MAX_PAGES - pagesRef.current.length;
    if (remainingSlots <= 0) {
      setExtractError(`Maximum ${MAX_PAGES} pages supported per extraction.`);
      return;
    }

    const added: CapturePageItem[] = [];
    for (const file of incoming.slice(0, remainingSlots)) {
      try {
        const isExcel = isExcelSpreadsheetFile(file);
        if (isExcel) {
          added.push({
            id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            file,
            isPdf: false,
            isHeic: false,
            isExcel: true,
            previewUrl: null,
            previewError: false,
            rotationDeg: 0,
            scanEnhance: false,
          });
          continue;
        }
        const mime = resolveSupportedMimeType(file);
        const isPdf = mime === 'application/pdf';
        const isHeic = mime === 'image/heic' || mime === 'image/heif';
        added.push({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          file,
          isPdf,
          isHeic,
          isExcel: false,
          previewUrl: !isPdf ? URL.createObjectURL(file) : null,
          previewError: false,
          rotationDeg: 0,
          scanEnhance: false,
        });
      } catch (err) {
        setExtractError(err instanceof Error ? err.message : 'Unsupported file selected.');
      }
    }

    if (added.length > 0) {
      setPages((prev) => {
        const next = [...prev, ...added];
        setActiveIndex(prev.length);
        return next;
      });
    }
  };

  const removePage = (id: string) => {
    setPages((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      const next = prev.filter((p) => p.id !== id);
      setActiveIndex((idx) => Math.max(0, Math.min(idx, next.length - 1)));
      return next;
    });
    setExtractError(null);
  };

  const regeneratePreview = async (pageId: string, nextRotation: 0 | 90 | 180 | 270, nextEnhance: boolean) => {
    const current = pagesRef.current.find((p) => p.id === pageId);
    if (!current || current.isPdf || current.isHeic || current.isExcel) return;

    const { blob, transformed } = await renderTransformedImageBlob(current.file, {
      rotationDeg: nextRotation,
      scanEnhance: nextEnhance,
      maxDimension: 1200,
      quality: 0.85,
    });

    const nextUrl = transformed ? URL.createObjectURL(blob) : URL.createObjectURL(current.file);
    setPages((prev) =>
      prev.map((p) => {
        if (p.id !== pageId) return p;
        if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
        return {
          ...p,
          rotationDeg: nextRotation,
          scanEnhance: nextEnhance,
          previewUrl: nextUrl,
          previewError: false,
        };
      })
    );
  };

  const handleRotateActive = () => {
    if (!activePage || activePage.isPdf || activePage.isHeic) return;
    const nextRotation = (((activePage.rotationDeg + 90) % 360) as 0 | 90 | 180 | 270);
    setPages((prev) =>
      prev.map((p) => (p.id === activePage.id ? { ...p, rotationDeg: nextRotation } : p))
    );
    void regeneratePreview(activePage.id, nextRotation, activePage.scanEnhance);
  };

  const handleToggleScanEnhance = () => {
    if (!activePage || activePage.isPdf || activePage.isHeic) return;
    const nextEnhance = !activePage.scanEnhance;
    setPages((prev) =>
      prev.map((p) => (p.id === activePage.id ? { ...p, scanEnhance: nextEnhance } : p))
    );
    void regeneratePreview(activePage.id, activePage.rotationDeg, nextEnhance);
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
    const scale = maxEdge > 1800 ? 1800 / maxEdge : 1;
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
        const captured = new File([blob], `${mode}_p${pagesRef.current.length + 1}_${Date.now()}.jpg`, {
          type: 'image/jpeg',
        });
        addFiles([captured]);
      },
      'image/jpeg',
      0.88
    );
  };

  const handleExtract = async () => {
    if (pages.length === 0) return;
    setExtracting(true);
    setExtractError(null);
    const t0 = performance.now();
    try {
      const excelPages = pages.filter((p) => p.isExcel);
      const mediaPages = pages.filter((p) => !p.isExcel);

      const excelPromise =
        excelPages.length > 0
          ? Promise.all(excelPages.map((p) => parseExcelDocument({ file: p.file, mode, items, suppliers })))
          : Promise.resolve([] as ExtractedDocumentResult[]);

      const mediaPromise =
        mediaPages.length > 0
          ? extractDocumentDetails({
              pages: mediaPages.map((p) => ({
                file: p.file,
                rotationDeg: p.rotationDeg,
                scanEnhance: p.scanEnhance,
              })),
              mode,
              speedProfile,
              items,
              suppliers,
            })
          : Promise.resolve(null as ExtractedDocumentResult | null);

      const [excelResults, mediaResult] = await Promise.all([excelPromise, mediaPromise]);
      const combinedSources: ExtractedDocumentResult[] = [
        ...excelResults,
        ...(mediaResult ? [mediaResult] : []),
      ];

      const result: ExtractedDocumentResult = {
        supplierId: combinedSources.find((r) => r.supplierId)?.supplierId || '',
        supplierName: combinedSources.find((r) => r.supplierName)?.supplierName || '',
        invoiceNumber: combinedSources.find((r) => r.invoiceNumber)?.invoiceNumber || '',
        documentDate: combinedSources.find((r) => r.documentDate)?.documentDate || '',
        department: combinedSources.find((r) => r.department)?.department || '',
        grandTotal: combinedSources.reduce((sum, r) => sum + (r.grandTotal || 0), 0),
        remarks: combinedSources.map((r) => r.remarks).filter(Boolean).join(' · '),
        items: combinedSources.flatMap((r) => r.items),
      };

      const durationSec = ((performance.now() - t0) / 1000).toFixed(1);
      if (result.items.length === 0) {
        pushToast({
          title: 'No line items detected',
          description: 'Try toggling Enhance Contrast or Deep Scan if the bill text is faint or handwritten.',
          variant: 'warning',
        });
      } else {
        pushToast({
          title: `Extracted ${result.items.length} item${result.items.length === 1 ? '' : 's'} in ${durationSec}s`,
          description: 'Review the auto-filled details and make any adjustments before saving.',
          variant: 'success',
        });
      }
      onExtracted(result, pages[0].file);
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

  const onlyExcelQueued = pages.length > 0 && pages.every((p) => p.isExcel);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-4">
      <div className="w-full max-w-2xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2rem)] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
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

        {/* Speed / Accuracy Profile Bar */}
        {onlyExcelQueued ? (
          <div className="flex flex-wrap items-center justify-between gap-2 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 rounded-lg px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">
            <span className="flex items-center gap-1.5 font-medium">
              <FileSpreadsheet className="w-4 h-4" />
              Excel / CSV Spreadsheet Parser · Instant Auto-Fill
            </span>
            <button
              type="button"
              onClick={() => downloadBillChallanExcelTemplate(mode)}
              className="inline-flex items-center gap-1 font-medium underline hover:opacity-80"
            >
              <Download className="w-3.5 h-3.5" />
              Sample Template (.xlsx)
            </button>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 text-xs">
            <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300 font-medium px-1">
              <Zap className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>Extraction Mode</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {SPEED_OPTIONS.map((opt) => {
                const selected = speedProfile === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSpeedProfile(opt.id)}
                    title={opt.hint}
                    className={`px-2.5 py-1.5 rounded-md font-medium transition-colors text-center ${
                      selected
                        ? 'bg-slate-900 dark:bg-amber-600 text-white'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-amber-500'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Capture / Upload Selector Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <button
            type="button"
            onClick={() => void startLiveCamera()}
            disabled={pages.length >= MAX_PAGES}
            className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-amber-500 font-medium text-slate-800 dark:text-slate-200 disabled:opacity-50"
          >
            <Camera className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            {pages.length > 0 ? 'Snap Another Page' : 'Live Camera Capture'}
          </button>

          <label className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-amber-500 font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
            <Camera className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            Device Camera Shot
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => {
                addFiles(e.target.files);
                e.currentTarget.value = '';
              }}
              className="hidden"
            />
          </label>

          <label className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-amber-500 font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
            <Upload className="w-4 h-4 text-slate-600 dark:text-slate-300" />
            {pages.length > 0 ? 'Add Photo / PDF / Excel' : 'Upload Excel / PDF / Photo'}
            <input
              type="file"
              multiple
              accept="image/*,application/pdf,.pdf,.xlsx,.xls,.csv"
              onChange={(e) => {
                addFiles(e.target.files);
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
                Capture Page {pages.length + 1}
              </button>
            </div>
          </div>
        )}

        {/* Active Page Preview & Enhancement Toolbar */}
        {!cameraActive && activePage && (
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-3 bg-slate-50 dark:bg-slate-800/50 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                {activePage.isExcel ? (
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <FileText className="w-4 h-4 text-amber-600 shrink-0" />
                )}
                <span className="font-medium truncate text-slate-900 dark:text-slate-100 max-w-[200px]">
                  {activePage.file.name}
                </span>
                <span className="font-mono tabular-nums text-slate-500 shrink-0">
                  ({(activePage.file.size / 1024).toFixed(0)} KB)
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {!activePage.isPdf && !activePage.isHeic && !activePage.isExcel && (
                  <>
                    <button
                      type="button"
                      onClick={handleRotateActive}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-amber-500"
                      title="Rotate 90° clockwise"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      Rotate
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleScanEnhance}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded border transition-colors ${
                        activePage.scanEnhance
                          ? 'border-amber-600 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-medium'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-amber-500'
                      }`}
                      title="Boost text contrast for faint or shadowed camera shots"
                    >
                      <Contrast className="w-3.5 h-3.5" />
                      Enhance
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => removePage(activePage.id)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-red-600 hover:border-red-400"
                  title="Remove page"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {activePage.previewUrl && !activePage.previewError ? (
              <div className="max-h-72 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 flex items-center justify-center">
                <img
                  src={activePage.previewUrl}
                  alt="Captured document preview"
                  onError={() =>
                    setPages((prev) =>
                      prev.map((p) => (p.id === activePage.id ? { ...p, previewError: true } : p))
                    )
                  }
                  className="max-h-72 w-auto object-contain"
                />
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                {activePage.isExcel ? (
                  <div className="flex flex-col items-center gap-1.5">
                    <FileSpreadsheet className="w-7 h-7 text-emerald-600 dark:text-emerald-400" />
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      Excel / CSV sheet ready for instant header &amp; line-item extraction.
                    </span>
                    <span className="text-[11px]">
                      Reads Supplier, Invoice/Challan No, Date, Items, Quantities, Units, Rates, Discount % &amp; GST %.
                    </span>
                  </div>
                ) : activePage.isPdf ? (
                  'PDF document ready for fast multi-line extraction.'
                ) : (
                  'Image file ready for extraction (inline preview unsupported by this browser).'
                )}
              </div>
            )}

            {/* Multi-Page Thumbnails */}
            <div className="flex items-center gap-2 overflow-x-auto pt-1">
              {pages.map((p, idx) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  className={`relative shrink-0 w-14 h-14 rounded-lg border overflow-hidden flex items-center justify-center text-[10px] font-medium ${
                    idx === activeIndex
                      ? 'border-amber-600 ring-2 ring-amber-500/30 bg-white dark:bg-slate-900'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 opacity-75 hover:opacity-100'
                  }`}
                >
                  {p.previewUrl && !p.previewError ? (
                    <img src={p.previewUrl} alt={`Page ${idx + 1}`} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-slate-600 dark:text-slate-300 px-1 truncate">
                      {p.isExcel ? 'XLS' : p.isPdf ? 'PDF' : `P${idx + 1}`}
                    </span>
                  )}
                  <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-slate-900/80 text-white text-[9px] font-mono">
                    {idx + 1}
                  </span>
                </button>
              ))}
              {pages.length < MAX_PAGES && (
                <label className="shrink-0 w-14 h-14 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-amber-500 flex flex-col items-center justify-center gap-0.5 text-[10px] text-slate-500 cursor-pointer">
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                  <input
                    type="file"
                    multiple
                    accept="image/*,application/pdf,.pdf,.xlsx,.xls,.csv"
                    onChange={(e) => {
                      addFiles(e.target.files);
                      e.currentTarget.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              )}
            </div>
          </div>
        )}

        {/* Empty Drop Zone */}
        {!cameraActive && pages.length === 0 && (
          <div className="space-y-2.5">
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                addFiles(e.dataTransfer.files);
              }}
              className={`flex flex-col items-center justify-center gap-2 py-9 px-4 border-2 border-dashed rounded-xl cursor-pointer text-center transition-colors ${
                isDragging
                  ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-950/20'
                  : 'border-slate-300 dark:border-slate-700 hover:border-amber-500 bg-slate-50/70 dark:bg-slate-800/30'
              }`}
            >
              <FileUp className="w-7 h-7 text-slate-400" />
              <div className="text-xs">
                <p className="font-medium text-slate-800 dark:text-slate-200">
                  Choose or drop Excel bills/challans (.xlsx, .xls, .csv), images, or PDFs
                </p>
                <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                  Supports up to {MAX_PAGES} files/pages (JPG, PNG, WEBP, HEIC, PDF, or Excel/CSV)
                </p>
              </div>
              <input
                type="file"
                multiple
                accept="image/*,application/pdf,.pdf,.xlsx,.xls,.csv"
                onChange={(e) => {
                  addFiles(e.target.files);
                  e.currentTarget.value = '';
                }}
                className="hidden"
              />
            </label>
            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={() => downloadBillChallanExcelTemplate(mode)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                <Download className="w-3.5 h-3.5" />
                Download Sample Excel Template (.xlsx)
              </button>
            </div>
          </div>
        )}

        {extractError && (
          <div className="flex items-start gap-2.5 p-3 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/35 text-xs text-red-800 dark:text-red-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{extractError}</span>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
          <span className="text-slate-500 dark:text-slate-400">
            {pages.length > 0
              ? onlyExcelQueued
                ? `${pages.length} spreadsheet${pages.length === 1 ? '' : 's'} queued · Instant Excel/CSV import`
                : `${pages.length} file${pages.length === 1 ? '' : 's'} queued · ${
                    SPEED_OPTIONS.find((s) => s.id === speedProfile)?.hint
                  }`
              : 'Ready to capture or upload'}
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 font-medium text-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={pages.length === 0 || extracting}
              onClick={() => void handleExtract()}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-slate-900 dark:bg-amber-600 text-white font-medium hover:opacity-90 disabled:opacity-50"
            >
              {extracting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Extracting ({elapsedSec.toFixed(1)}s)...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Extract &amp; Auto-Fill</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
