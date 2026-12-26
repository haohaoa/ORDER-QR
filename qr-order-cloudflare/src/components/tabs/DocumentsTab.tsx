import React, { useState } from 'react';
import { ExternalLink, FileText, Plus, Trash2, Upload, X } from 'lucide-react';
import { apiRequest } from '../../services/api';
import type { DocumentItem, User } from '../../types';
import { fileToBase64, formatDateTime } from '../../utils/format';
import { useDialog } from '../AppDialogProvider';

interface DocumentsTabProps {
  user: User;
  documents: DocumentItem[];
  onRefresh: () => void;
}

export const DocumentsTab: React.FC<DocumentsTabProps> = ({ user, documents, onRefresh }) => {
  const { confirm, toast } = useDialog();
  const canManage = user.permissions.manageGeneral;
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<Partial<DocumentItem>>({ title: '', category: 'Chính sách', url: '', description: '' });
  const [uploading, setUploading] = useState(false);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const base64Data = await fileToBase64(file);
      const res = await apiRequest<{ url: string; fileId: string; fileName: string }>('uploadFile', {
        fileName: file.name,
        mimeType: file.type,
        base64Data,
      });
      if (res.ok) {
        setForm({ ...form, url: res.url, fileName: res.fileName, driveFileId: res.fileId });
        toast('Đã tải tài liệu lên hệ thống!', 'success');
      }
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiRequest('saveDocument', form);
    if (!res.ok) {
      toast(res.error || 'Không có quyền lưu tài liệu', 'error');
      return;
    }
    toast('Đã lưu tài liệu!', 'success');
    setModalOpen(false);
    setForm({ title: '', category: 'Chính sách', url: '', description: '' });
    onRefresh();
  };

  const handleDelete = async (doc: DocumentItem) => {
    const ok = await confirm('Xóa tài liệu', `Xóa "${doc.title}"?`, { danger: true });
    if (!ok) return;
    const res = await apiRequest('deleteDocument', { id: doc.id });
    if (res.ok) {
      toast('Đã xóa tài liệu', 'success');
      onRefresh();
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-slate-500">
          Kho tài liệu, SOP & hóa đơn (tất cả nhân viên xem được; chỉ Quản lý chung chỉnh sửa).
        </p>
        {canManage && (
          <button
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-amber-600 cursor-pointer"
          >
            <Plus className="h-4 w-4" /> Thêm tài liệu
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {documents.map((doc) => (
          <div key={doc.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs flex flex-col justify-between">
            <div>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                    <FileText className="h-4 w-4" />
                  </div>
                  <div>
                    <span className="text-[11px] font-bold uppercase text-amber-700">{doc.category}</span>
                    <h3 className="text-sm font-extrabold text-slate-900">{doc.title}</h3>
                  </div>
                </div>
                {canManage && (
                  <button onClick={() => handleDelete(doc)} className="text-slate-400 hover:text-rose-600 cursor-pointer">
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
              <p className="mt-2.5 text-xs text-slate-600 leading-relaxed">{doc.description}</p>
            </div>
            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
              <span className="text-slate-400">
                {doc.uploadedBy} • {formatDateTime(doc.createdAt)}
              </span>
              {doc.url && (
                <a
                  href={doc.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-bold text-slate-900 hover:text-amber-600"
                >
                  Mở file <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </div>
        ))}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]">
          <form onSubmit={handleSave} className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-slate-900">Thêm tài liệu / hóa đơn</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>
            <input
              required
              value={form.title || ''}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Tiêu đề tài liệu"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              value={form.category || ''}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              placeholder="Danh mục (Chính sách / Hóa đơn / SOP)"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <textarea
              rows={2}
              value={form.description || ''}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Mô tả ngắn..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="flex gap-2">
              <input
                value={form.url || ''}
                onChange={(e) => setForm({ ...form, url: e.target.value })}
                placeholder="Link tài liệu..."
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <label className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-amber-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 transition cursor-pointer">
                <Upload className="h-3.5 w-3.5" /> {uploading ? '...' : 'Tải lên'}
                <input type="file" onChange={handleUpload} className="hidden" />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setModalOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm cursor-pointer">
                Hủy
              </button>
              <button type="submit" className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-bold text-white cursor-pointer">
                Lưu tài liệu
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
