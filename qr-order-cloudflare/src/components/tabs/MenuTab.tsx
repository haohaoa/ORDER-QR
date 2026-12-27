import React, { useMemo, useState } from 'react';
import { FolderPlus, Pencil, Plus, Search, Star, Trash2, Upload, UtensilsCrossed, X } from 'lucide-react';
import { apiRequest } from '../../services/api';
import type { MenuCategory, MenuItem, MenuOptionGroup, User } from '../../types';
import { fileToBase64, formatNumberInput, formatVnd, normalizeDriveImageUrl, parseNumberInput } from '../../utils/format';
import { useDialog } from '../AppDialogProvider';
import { ImageCarousel } from '../ImageCarousel';

interface MenuTabProps {
  user: User;
  categories: MenuCategory[];
  menu: MenuItem[];
  onRefresh: () => void;
  onMenuUpsert?: (item: MenuItem, tempId?: string) => void;
  onMenuRemoved?: (itemId: string) => void;
  onMenuReplaced?: (items: MenuItem[]) => void;
  onCategoriesReplaced?: (cats: MenuCategory[]) => void;
}

export const MenuTab: React.FC<MenuTabProps> = ({
  user,
  categories,
  menu,
  onRefresh,
  onMenuUpsert,
  onMenuRemoved,
  onMenuReplaced,
  onCategoriesReplaced,
}) => {
  const { confirm, toast } = useDialog();
  const canManage = user.permissions.manageGeneral;

  const [selectedCategory, setSelectedCategory] = useState('Tất cả');
  const [searchQuery, setSearchQuery] = useState('');
  const [editing, setEditing] = useState<(Partial<MenuItem> & { imagesList: string[] }) | null>(null);
  const [uploading, setUploading] = useState(false);
  const [newUrlInput, setNewUrlInput] = useState('');

  // Category manager modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);

  // Quick add category inside dish modal
  const [quickCatName, setQuickCatName] = useState('');
  const [showQuickCat, setShowQuickCat] = useState(false);

  const allCategoryNames = useMemo(() => {
    const names = new Set<string>(categories.map((c) => c.name));
    menu.forEach((m) => {
      if (m.category) names.add(m.category);
    });
    return Array.from(names);
  }, [categories, menu]);

  const filterTabs = useMemo(() => ['Tất cả', ...allCategoryNames], [allCategoryNames]);

  const groupedMenu = useMemo(() => {
    const q = searchQuery
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    const filtered = menu.filter((m) => {
      if (selectedCategory !== 'Tất cả' && (m.category || '') !== selectedCategory) return false;
      if (!q) return true;
      const hay = `${m.name || ''} ${m.category || ''} ${m.description || ''}`
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      return hay.includes(q);
    });
    const map = new Map<string, MenuItem[]>();
    filtered.forEach((item) => {
      const cat = item.category || 'Chưa phân loại';
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat)!.push(item);
    });
    return Array.from(map.entries());
  }, [menu, selectedCategory, searchQuery]);

  const openNewDish = (defaultCategory?: string) => {
    const cat =
      defaultCategory && defaultCategory !== 'Tất cả'
        ? defaultCategory
        : categories[0]?.name || allCategoryNames[0] || '';
    setShowQuickCat(categories.length === 0 && allCategoryNames.length === 0);
    setQuickCatName('');
    setNewUrlInput('');
    setEditing({
      name: '',
      category: cat,
      price: 35000,
      description: '',
      imageUrl: '',
      imagesList: [],
      available: true,
      featured: false,
      options: [],
    });
  };

  const openEditDish = (item: MenuItem) => {
    const imgs =
      Array.isArray(item.images) && item.images.length > 0
        ? item.images
        : item.imageUrl
        ? [item.imageUrl]
        : [];
    setShowQuickCat(false);
    setQuickCatName('');
    setNewUrlInput('');
    setEditing({ ...item, imagesList: imgs.map(normalizeDriveImageUrl) });
  };

  const handleMultiUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length || !editing) return;
    setUploading(true);
    try {
      const uploadedUrls: string[] = [];
      for (const file of files) {
        const base64Data = await fileToBase64(file);
        const res = await apiRequest<{ url: string }>('uploadFile', {
          fileName: file.name,
          mimeType: file.type,
          base64Data,
        });
        if (res.ok && res.url) {
          uploadedUrls.push(normalizeDriveImageUrl(res.url));
        } else {
          toast(`Lỗi tải "${file.name}": ${res.error || 'Thất bại'}`, 'error');
        }
      }
      if (uploadedUrls.length > 0) {
        setEditing((prev) =>
          prev ? { ...prev, imagesList: [...prev.imagesList, ...uploadedUrls] } : prev
        );
        toast(`Đã tải thành công ${uploadedUrls.length} ảnh!`, 'success');
      }
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const addImageByUrl = () => {
    if (!editing || !newUrlInput.trim()) return;
    setEditing({
      ...editing,
      imagesList: [...editing.imagesList, normalizeDriveImageUrl(newUrlInput.trim())],
    });
    setNewUrlInput('');
  };

  const removeImage = (idx: number) => {
    if (!editing) return;
    setEditing({ ...editing, imagesList: editing.imagesList.filter((_, i) => i !== idx) });
  };

  const setAsCover = (idx: number) => {
    if (!editing || idx === 0) return;
    const next = [...editing.imagesList];
    const [picked] = next.splice(idx, 1);
    next.unshift(picked);
    setEditing({ ...editing, imagesList: next });
  };

  /* ---- Option Groups Builder (Size / Topping) ---- */
  const addOptionGroup = (preset: 'size' | 'topping' | 'custom') => {
    if (!editing) return;
    const newGroup: MenuOptionGroup =
      preset === 'size'
        ? {
            name: 'Size',
            type: 'single',
            choices: [
              { label: 'Size M', extraPrice: 0 },
              { label: 'Size L', extraPrice: 10000 },
            ],
          }
        : preset === 'topping'
        ? {
            name: 'Topping thêm',
            type: 'multi',
            choices: [
              { label: 'Trân châu đen', extraPrice: 8000 },
              { label: 'Thạch dừa', extraPrice: 8000 },
            ],
          }
        : {
            name: 'Mức đường / Đá',
            type: 'single',
            choices: [
              { label: '100% đường', extraPrice: 0 },
              { label: '70% đường', extraPrice: 0 },
            ],
          };
    setEditing({ ...editing, options: [...(editing.options || []), newGroup] });
  };

  const updateOptionGroup = (gIdx: number, patch: Partial<MenuOptionGroup>) => {
    if (!editing) return;
    const groups = [...(editing.options || [])];
    groups[gIdx] = { ...groups[gIdx], ...patch };
    setEditing({ ...editing, options: groups });
  };

  const removeOptionGroup = (gIdx: number) => {
    if (!editing) return;
    setEditing({ ...editing, options: (editing.options || []).filter((_, i) => i !== gIdx) });
  };

  const addChoice = (gIdx: number) => {
    if (!editing) return;
    const groups = [...(editing.options || [])];
    groups[gIdx] = {
      ...groups[gIdx],
      choices: [...groups[gIdx].choices, { label: '', extraPrice: 0 }],
    };
    setEditing({ ...editing, options: groups });
  };

  const updateChoice = (gIdx: number, cIdx: number, patch: { label?: string; extraPrice?: number }) => {
    if (!editing) return;
    const groups = [...(editing.options || [])];
    const choices = [...groups[gIdx].choices];
    choices[cIdx] = { ...choices[cIdx], ...patch };
    groups[gIdx] = { ...groups[gIdx], choices };
    setEditing({ ...editing, options: groups });
  };

  const removeChoice = (gIdx: number, cIdx: number) => {
    if (!editing) return;
    const groups = [...(editing.options || [])];
    groups[gIdx] = {
      ...groups[gIdx],
      choices: groups[gIdx].choices.filter((_, i) => i !== cIdx),
    };
    setEditing({ ...editing, options: groups });
  };

  const handleCreateQuickCategory = async () => {
    const name = quickCatName.trim();
    if (!name) {
      toast('Nhập tên loại thực đơn trước khi tạo.', 'warning');
      return;
    }
    const res = await apiRequest<{ categories?: MenuCategory[] }>('saveMenuCategory', { name });
    if (!res.ok) {
      toast(res.error || 'Không tạo được loại thực đơn', 'error');
      return;
    }
    if (res.categories && onCategoriesReplaced) onCategoriesReplaced(res.categories);
    toast(`Đã tạo loại "${name}"!`, 'success');
    if (editing) setEditing({ ...editing, category: name });
    setQuickCatName('');
    setShowQuickCat(false);
    if (!res.categories) onRefresh();
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    const res = await apiRequest<{ categories?: MenuCategory[] }>('saveMenuCategory', {
      id: editingCatId || undefined,
      name: catName.trim(),
      description: catDesc.trim(),
    });
    if (!res.ok) {
      toast(res.error || 'Không thể lưu loại', 'error');
      return;
    }
    if (res.categories && onCategoriesReplaced) onCategoriesReplaced(res.categories);
    toast(editingCatId ? 'Đã cập nhật loại thực đơn!' : 'Đã thêm loại thực đơn mới!', 'success');
    setCatName('');
    setCatDesc('');
    setEditingCatId(null);
    if (!res.categories) onRefresh();
  };

  const handleDeleteCategory = async (cat: MenuCategory) => {
    const usedCount = menu.filter((m) => m.category === cat.name).length;
    const ok = await confirm(
      'Xóa loại thực đơn',
      usedCount > 0
        ? `Loại "${cat.name}" đang có ${usedCount} món. Bạn chắc chắn muốn xóa?`
        : `Xóa loại "${cat.name}"?`,
      { danger: true }
    );
    if (!ok) return;
    const res = await apiRequest<{ categories?: MenuCategory[] }>('deleteMenuCategory', { id: cat.id });
    if (res.ok) {
      if (res.categories && onCategoriesReplaced) onCategoriesReplaced(res.categories);
      toast('Đã xóa loại thực đơn', 'success');
      if (!res.categories) onRefresh();
    } else {
      toast(res.error || 'Không thể xóa loại', 'error');
    }
  };

  const handleSaveDish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const dishName = String(editing.name || '').trim();
    if (!dishName) {
      toast('Vui lòng nhập Tên món ăn!', 'warning');
      return;
    }
    if (!editing.category || !editing.category.trim()) {
      toast('Bắt buộc chọn loại thực đơn cho món ăn! Nếu chưa có loại, hãy bấm "+ Tạo loại mới".', 'warning');
      setShowQuickCat(true);
      return;
    }
    const price = Number(editing.price || 0);
    if (Number.isNaN(price) || price <= 0) {
      toast('Vui lòng nhập Giá bán lớn hơn 0 ₫!', 'warning');
      return;
    }
    const cleanImgs = editing.imagesList.map(normalizeDriveImageUrl).filter(Boolean);
    if (cleanImgs.length === 0) {
      toast('Bắt buộc tải lên ít nhất 1 hình ảnh cho món ăn!', 'warning');
      return;
    }
    if (uploading) {
      toast('Ảnh đang tải lên, vui lòng đợi xong rồi mới bấm Lưu!', 'info');
      return;
    }
    const cleanOptions = (editing.options || [])
      .map((g) => ({
        name: g.name.trim(),
        type: g.type,
        choices: (g.choices || [])
          .map((c) => ({ label: c.label.trim(), extraPrice: Number(c.extraPrice || 0) }))
          .filter((c) => c.label.length > 0),
      }))
      .filter((g) => g.name.length > 0 && g.choices.length > 0);

    const payload = {
      id: editing.id,
      name: dishName,
      category: editing.category.trim(),
      price: Number(editing.price || 0),
      description: editing.description || '',
      imageUrl: cleanImgs[0] || '',
      images: cleanImgs,
      available: editing.available ?? true,
      featured: editing.featured ?? false,
      options: cleanOptions,
    };
    const isNew = !payload.id;
    const tempId = payload.id || `temp_m_${Date.now()}`;
    const optimistic: MenuItem = {
      id: tempId,
      name: payload.name,
      category: payload.category,
      price: payload.price,
      description: payload.description,
      imageUrl: payload.imageUrl,
      images: payload.images,
      available: payload.available,
      featured: payload.featured,
      options: payload.options,
      updatedAt: new Date().toISOString(),
    };
    // Hiển thị tức thì trên giao diện (0ms), sau đó thay bằng dữ liệu thật từ server
    if (onMenuUpsert) onMenuUpsert(optimistic);
    setEditing(null);

    const res = await apiRequest<{ menu?: MenuItem[] }>('saveMenuItem', payload);
    if (!res.ok) {
      if (isNew && onMenuRemoved) onMenuRemoved(tempId);
      toast(res.error || 'Không thể lưu món', 'error');
      void onRefresh();
      return;
    }
    if (res.menu && onMenuReplaced) {
      onMenuReplaced(res.menu);
    } else {
      void onRefresh();
    }
    toast('Đã lưu món ăn thành công!', 'success');
  };

  const toggleAvailable = async (item: MenuItem) => {
    const nextItem = { ...item, available: !item.available };
    if (onMenuUpsert) onMenuUpsert(nextItem);
    const res = await apiRequest<{ menu?: MenuItem[] }>('saveMenuItem', nextItem);
    if (res.ok) {
      if (res.menu && onMenuReplaced) onMenuReplaced(res.menu);
      toast(`Đã cập nhật trạng thái "${item.name}"`, 'success');
    } else {
      if (onMenuUpsert) onMenuUpsert(item);
      toast(res.error || 'Không có quyền', 'error');
    }
  };

  const handleDeleteDish = async (item: MenuItem) => {
    const ok = await confirm('Xóa món ăn', `Xóa "${item.name}" khỏi thực đơn?`, { danger: true });
    if (!ok) return;
    if (onMenuRemoved) onMenuRemoved(item.id);
    const res = await apiRequest('deleteMenuItem', { id: item.id });
    if (res.ok) {
      toast('Đã xóa món', 'success');
    } else {
      toast(res.error || 'Không thể xóa món', 'error');
      void onRefresh();
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">
          Tổng cộng <b>{menu.length}</b> món thuộc <b>{allCategoryNames.length}</b> loại thực đơn.
        </p>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setCatModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
            >
              <FolderPlus className="h-4 w-4" /> Thêm / Sửa loại ({categories.length})
            </button>
            <button
              onClick={() => openNewDish(selectedCategory)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-amber-600 cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Thêm món mới
            </button>
          </div>
        )}
      </div>

      {/* Search bar — tìm nhanh theo tên món, loại hoặc mô tả (hỗ trợ gõ không dấu) */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Tìm món ăn, đồ uống, loại thực đơn..."
          aria-label="Tìm kiếm món ăn"
          className="w-full rounded-2xl border border-slate-200 bg-white pl-10 pr-10 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 shadow-xs focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-100"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="Xóa từ khóa tìm kiếm"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Category filter pills — tự xuống dòng gọn, không cắt nút & không hiện thanh cuộn ngang */}
      <div className="flex flex-wrap gap-1.5 sm:gap-2">
        {filterTabs.map((cat) => {
          const count = cat === 'Tất cả' ? menu.length : menu.filter((m) => m.category === cat).length;
          return (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              {cat} <span className="opacity-70">({count})</span>
            </button>
          );
        })}
        {canManage && (
          <button
            onClick={() => {
              setEditingCatId(null);
              setCatName('');
              setCatDesc('');
              setCatModalOpen(true);
            }}
            className="shrink-0 inline-flex items-center gap-1 rounded-xl border border-dashed border-amber-400 bg-amber-50/70 px-3 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> Loại mới
          </button>
        )}
      </div>

      {/* Grouped dishes */}
      {groupedMenu.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          {searchQuery.trim() ? (
            <>
              Không tìm thấy món phù hợp với <b>"{searchQuery.trim()}"</b>.{' '}
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory('Tất cả');
                }}
                className="font-bold text-amber-700 underline cursor-pointer"
              >
                Xóa bộ lọc
              </button>
            </>
          ) : (
            <>
              Chưa có món ăn nào. Hãy tạo <b>Loại thực đơn</b> rồi bấm <b>Thêm món mới</b>.
            </>
          )}
        </div>
      ) : (
        <div className="space-y-7">
          {groupedMenu.map(([categoryName, items]) => (
            <section key={categoryName} className="space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <h2 className="text-base font-extrabold text-slate-900">
                  {categoryName}{' '}
                  <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
                    {items.length} món
                  </span>
                </h2>
                {canManage && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {(() => {
                      const catObj = categories.find((c) => c.name === categoryName);
                      if (!catObj) return null;
                      return (
                        <>
                          <button
                            onClick={() => {
                              setEditingCatId(catObj.id);
                              setCatName(catObj.name);
                              setCatDesc(catObj.description || '');
                              setCatModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                            title="Sửa tên loại"
                          >
                            <Pencil className="h-3 w-3" /> Sửa
                          </button>
                          <button
                            onClick={() => void handleDeleteCategory(catObj)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Xóa loại"
                          >
                            <Trash2 className="h-3 w-3" /> Xóa
                          </button>
                        </>
                      );
                    })()}
                    <button
                      onClick={() => openNewDish(categoryName)}
                      className="text-xs font-semibold text-amber-700 hover:text-amber-900 cursor-pointer"
                    >
                      + Thêm món
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-3">
                {items.map((item) => {
                  const imgs = item.images?.length ? item.images : item.imageUrl ? [item.imageUrl] : [];
                  return (
                    <div
                      key={item.id}
                      className="overflow-hidden rounded-xl sm:rounded-2xl border border-slate-200 bg-white shadow-xs flex flex-col"
                    >
                      <div className="relative">
                        {/* Cho phép vuốt qua lại xem đủ nhiều ảnh ngay trên thẻ món (kiểu Shopee) */}
                        <ImageCarousel
                          images={imgs}
                          alt={item.name}
                          heightClass="h-28 sm:h-40"
                          targetWidth={480}
                        />
                        <button
                          disabled={!canManage}
                          onClick={() => toggleAvailable(item)}
                          className={`absolute right-1.5 top-1.5 sm:right-3 sm:top-3 rounded-full px-2 py-0.5 sm:px-2.5 sm:py-1 text-[9px] sm:text-[11px] font-bold shadow cursor-pointer disabled:cursor-default ${
                            item.available ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                          }`}
                        >
                          {item.available ? 'Còn' : 'Hết'}
                        </button>
                      </div>
                      <div className="p-2.5 sm:p-4 flex-1 flex flex-col">
                        <div className="hidden sm:block text-[11px] font-semibold uppercase text-slate-400">{item.category}</div>
                        <h3 className="text-xs sm:text-sm font-bold text-slate-900 line-clamp-2 leading-tight">{item.name}</h3>
                        <p className="hidden sm:block text-xs text-slate-500 line-clamp-2 mt-1 flex-1">{item.description}</p>
                        <div className="mt-auto pt-2 flex items-center justify-between gap-1">
                          <span className="text-xs sm:text-sm font-extrabold text-amber-700 whitespace-nowrap">{formatVnd(item.price)}</span>
                          {canManage && (
                            <div className="flex gap-1">
                              <button
                                onClick={() => openEditDish(item)}
                                aria-label={`Sửa món ${item.name}`}
                                title="Sửa món"
                                className="rounded-lg border border-slate-200 p-1 sm:p-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer"
                              >
                                <Pencil className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                              </button>
                              <button
                                onClick={() => handleDeleteDish(item)}
                                aria-label={`Xóa món ${item.name}`}
                                title="Xóa món"
                                className="rounded-lg border border-rose-200 p-1 sm:p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Modal Quản lý loại thực đơn */}
      {catModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-slate-900">Quản lý loại thực đơn</h3>
              <button
                onClick={() => {
                  setCatModalOpen(false);
                  setEditingCatId(null);
                  setCatName('');
                  setCatDesc('');
                }}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCategory} className="space-y-2.5 rounded-2xl bg-slate-50 p-3.5 border border-slate-200">
              <input
                required
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="Tên loại (VD: Đồ uống, Món nướng, Lẩu...)"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              <div className="flex gap-2">
                <input
                  value={catDesc}
                  onChange={(e) => setCatDesc(e.target.value)}
                  placeholder="Mô tả ngắn (tùy chọn)"
                  className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-amber-600 cursor-pointer shrink-0"
                >
                  {editingCatId ? 'Cập nhật' : '+ Thêm loại'}
                </button>
              </div>
            </form>

            <div className="flex-1 overflow-y-auto space-y-2 thin-scroll">
              {categories.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">
                  Chưa có loại nào. Hãy thêm loại ở ô phía trên.
                </div>
              ) : (
                categories.map((cat) => (
                  <div
                    key={cat.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 truncate">{cat.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {menu.filter((m) => m.category === cat.name).length} món
                        {cat.description ? ` • ${cat.description}` : ''}
                      </div>
                    </div>
                    <div className="flex gap-1 shrink-0">
                      <button
                        onClick={() => {
                          setEditingCatId(cat.id);
                          setCatName(cat.name);
                          setCatDesc(cat.description || '');
                        }}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => handleDeleteCategory(cat)}
                        className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Thêm / Sửa Món ăn */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]">
          <form
            onSubmit={handleSaveDish}
            className="w-full max-w-lg rounded-3xl bg-white shadow-2xl max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="shrink-0 flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-100">
              <h3 className="text-lg font-extrabold text-slate-900">
                {editing.id ? 'Chỉnh sửa món ăn' : 'Thêm món ăn mới'}
              </h3>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setEditing(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-6 py-4 space-y-4 thin-scroll">

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tên món *</label>
              <input
                required
                value={editing.name || ''}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            {/* Bắt buộc chọn loại + tạo loại nhanh nếu chưa có */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700">Loại thực đơn *</label>
                <button
                  type="button"
                  onClick={() => setShowQuickCat((s) => !s)}
                  className="text-xs font-bold text-amber-700 hover:text-amber-900 cursor-pointer"
                >
                  {showQuickCat ? 'Đóng' : '+ Tạo loại mới'}
                </button>
              </div>
              <select
                required
                value={editing.category || ''}
                onChange={(e) => setEditing({ ...editing, category: e.target.value })}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium"
              >
                <option value="">-- Chọn loại thực đơn --</option>
                {allCategoryNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>

              {showQuickCat && (
                <div className="flex gap-2 rounded-xl bg-amber-50 p-2.5 border border-amber-200">
                  <input
                    value={quickCatName}
                    onChange={(e) => setQuickCatName(e.target.value)}
                    placeholder="Tên loại mới (VD: Trà sữa)"
                    className="flex-1 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleCreateQuickCategory}
                    className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                  >
                    Tạo & chọn
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Giá bán (₫) *</label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={formatNumberInput(editing.price)}
                  placeholder="0"
                  onChange={(e) => setEditing({ ...editing, price: parseNumberInput(e.target.value) })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
                />
              </div>
              <div className="flex items-end gap-4 pb-2">
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={editing.available ?? true}
                    onChange={(e) => setEditing({ ...editing, available: e.target.checked })}
                  />
                  Còn món
                </label>
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={editing.featured ?? false}
                    onChange={(e) => setEditing({ ...editing, featured: e.target.checked })}
                  />
                  Bán chạy
                </label>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Mô tả món</label>
              <textarea
                rows={2}
                value={editing.description || ''}
                onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            {/* Upload nhiều ảnh cùng lúc lên Drive */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700">
                  Hình ảnh món <span className="text-rose-600">*</span> ({editing.imagesList.length} ảnh — chọn nhiều ảnh cùng lúc)
                </label>
                <label className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer">
                  <Upload className="h-3.5 w-3.5" />
                  {uploading ? 'Đang tải...' : 'Tải nhiều ảnh'}
                  <input type="file" accept="image/*" multiple onChange={handleMultiUpload} className="hidden" />
                </label>
              </div>

              <div className="flex gap-2">
                <input
                  value={newUrlInput}
                  onChange={(e) => setNewUrlInput(e.target.value)}
                  placeholder="Hoặc dán thêm URL ảnh..."
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={addImageByUrl}
                  className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Thêm link
                </button>
              </div>

              {editing.imagesList.length > 0 && (
                <div className="grid grid-cols-3 gap-2">
                  {editing.imagesList.map((url, idx) => (
                    <div key={`${url}_${idx}`} className="relative group overflow-hidden rounded-xl border border-slate-200 h-20 bg-slate-100">
                      <img
                        src={normalizeDriveImageUrl(url)}
                        alt={`Ảnh ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                      {idx === 0 && (
                        <span className="absolute left-1 top-1 rounded bg-amber-400 px-1.5 py-0.5 text-[9px] font-bold text-slate-950">
                          Bìa
                        </span>
                      )}
                      <div className="absolute right-1 top-1 flex gap-1">
                        {idx !== 0 && (
                          <button
                            type="button"
                            onClick={() => setAsCover(idx)}
                            title="Đặt làm ảnh bìa"
                            className="rounded bg-slate-900/75 p-1 text-amber-300 cursor-pointer"
                          >
                            <Star className="h-3 w-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => removeImage(idx)}
                          title="Xóa ảnh"
                          className="rounded bg-rose-600/85 p-1 text-white cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Tùy chọn sản phẩm: Size (chọn 1 bắt buộc) & Topping (chọn nhiều) — gọn chặt kiểu Shopee */}
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <label className="text-xs font-extrabold text-slate-900">
                  Size / Topping
                </label>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => addOptionGroup('size')}
                    className="rounded-md bg-slate-900 px-2 py-1 text-[10px] font-bold text-white hover:bg-amber-600 cursor-pointer"
                  >
                    + Size
                  </button>
                  <button
                    type="button"
                    onClick={() => addOptionGroup('topping')}
                    className="rounded-md bg-amber-500 px-2 py-1 text-[10px] font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                  >
                    + Topping
                  </button>
                  <button
                    type="button"
                    onClick={() => addOptionGroup('custom')}
                    className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    + Khác
                  </button>
                </div>
              </div>

              {(editing.options || []).length === 0 ? (
                <div className="text-[11px] text-slate-400">
                  Chưa có. Bấm <b>+ Size</b> hoặc <b>+ Topping</b> để thêm.
                </div>
              ) : (
                <div className="space-y-2">
                  {(editing.options || []).map((group, gIdx) => (
                    <div
                      key={gIdx}
                      className="rounded-lg border border-slate-200 bg-white p-2 space-y-1.5"
                    >
                      <div className="flex items-center gap-1.5">
                        <input
                          value={group.name}
                          onChange={(e) => updateOptionGroup(gIdx, { name: e.target.value })}
                          placeholder="Tên (Size...)"
                          className="min-w-0 flex-1 rounded-md border border-slate-300 px-2 py-1 text-xs font-bold"
                        />
                        <select
                          value={group.type}
                          onChange={(e) =>
                            updateOptionGroup(gIdx, { type: e.target.value as 'single' | 'multi' })
                          }
                          className="shrink-0 rounded-md border border-slate-300 bg-white px-1.5 py-1 text-[11px] font-medium"
                        >
                          <option value="single">Chọn 1</option>
                          <option value="multi">Chọn nhiều</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => removeOptionGroup(gIdx)}
                          className="shrink-0 rounded-md border border-rose-200 p-1 text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Xóa nhóm"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="space-y-1">
                        {group.choices.map((ch, cIdx) => (
                          <div key={cIdx} className="flex items-center gap-1">
                            <input
                              value={ch.label}
                              onChange={(e) => updateChoice(gIdx, cIdx, { label: e.target.value })}
                              placeholder="VD: Size L"
                              className="min-w-0 flex-1 rounded-md border border-slate-200 px-2 py-1 text-xs"
                            />
                            <div className="relative shrink-0 w-24">
                              <input
                                type="text"
                                inputMode="numeric"
                                value={formatNumberInput(ch.extraPrice)}
                                placeholder="0"
                                onChange={(e) => updateChoice(gIdx, cIdx, { extraPrice: parseNumberInput(e.target.value) })}
                                className="w-full rounded-md border border-slate-200 pl-2 pr-5 py-1 text-xs text-right font-semibold"
                              />
                              <span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] text-slate-400">₫</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeChoice(gIdx, cIdx)}
                              className="shrink-0 p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                              title="Xóa lựa chọn"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() => addChoice(gIdx)}
                          className="text-[11px] font-bold text-amber-700 hover:text-amber-900 cursor-pointer pt-0.5"
                        >
                          + Thêm lựa chọn
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            </div>

            <div className="shrink-0 flex justify-end gap-2 px-5 sm:px-6 py-3.5 border-t border-slate-100 bg-slate-50/70">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-bold text-white hover:bg-amber-600 cursor-pointer"
              >
                Lưu món ăn
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
