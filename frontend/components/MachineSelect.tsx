'use client';
import { useState, useRef, useEffect, useMemo } from 'react';
import { Search, ChevronDown, Check, Monitor, X, Wifi, WifiOff } from 'lucide-react';
import { useI18n } from '@/lib/i18n';

export interface MachineItem {
  id: string;
  hostname: string;
  status?: string;
  public_ip?: string;
  current_user?: string;
}

interface MachineSelectProps {
  machines: (MachineItem | string)[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  allLabel?: string;
  showAllOption?: boolean;
  className?: string;
}

export default function MachineSelect({
  machines,
  value,
  onChange,
  placeholder,
  allLabel,
  showAllOption = true,
  className = '',
}: MachineSelectProps) {
  const { t } = useI18n();
  const activePlaceholder = placeholder ?? t('ui.select_machine_ph', 'Selecione uma máquina...');
  const activeAllLabel = allLabel ?? t('ui.all_machines', 'Todas as Máquinas');
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'online' | 'offline'>('all');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Normalize items
  const items: MachineItem[] = useMemo(() => {
    return machines.map((m) => {
      if (typeof m === 'string') {
        return { id: m, hostname: m };
      }
      return m;
    });
  }, [machines]);

  // Click outside to close
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener('mousedown', handleClickOutside);
      setTimeout(() => searchInputRef.current?.focus(), 50);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [open]);

  // Filtered items
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      // Status filter
      if (statusFilter === 'online' && item.status !== 'online') return false;
      if (statusFilter === 'offline' && item.status === 'online') return false;

      // Text search
      if (!q) return true;
      const hostMatch = (item.hostname || '').toLowerCase().includes(q);
      const ipMatch = (item.public_ip || '').toLowerCase().includes(q);
      const userMatch = (item.current_user || '').toLowerCase().includes(q);
      return hostMatch || ipMatch || userMatch;
    });
  }, [items, search, statusFilter]);

  // Current selected item
  const selectedItem = useMemo(() => {
    if (value === 'all' || !value) return null;
    return items.find((i) => i.id === value || i.hostname === value);
  }, [items, value]);

  const onlineCount = useMemo(() => items.filter((i) => i.status === 'online').length, [items]);
  const offlineCount = useMemo(() => items.filter((i) => i.status && i.status !== 'online').length, [items]);

  return (
    <div ref={containerRef} className={`relative inline-block text-left ${className}`}>
      {/* Trigger Button */}
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex items-center justify-between gap-2 bg-white dark:bg-gray-900/80 hover:bg-slate-50 dark:hover:bg-gray-800 border border-slate-300 dark:border-gray-700/80 hover:border-amber-500/50 rounded-lg px-3 py-1.5 text-xs text-slate-800 dark:text-gray-200 transition-all focus:outline-none focus:ring-1 focus:ring-amber-500/50 min-w-[200px] max-w-[280px] shadow-sm"
      >
        <div className="flex items-center gap-2 truncate">
          <Monitor size={14} className="text-amber-500 dark:text-amber-400 shrink-0" />
          {value === 'all' || !value ? (
            <span className="truncate text-slate-600 dark:text-gray-300 font-medium">
              {value === 'all' ? activeAllLabel : activePlaceholder}
            </span>
          ) : (
            <div className="flex items-center gap-1.5 truncate">
              {selectedItem?.status && (
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    selectedItem.status === 'online' ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-slate-400 dark:bg-gray-500'
                  }`}
                />
              )}
              <span className="font-semibold text-slate-900 dark:text-white truncate">
                {selectedItem?.hostname || value}
              </span>
            </div>
          )}
        </div>
        <ChevronDown
          size={14}
          className={`text-slate-400 dark:text-gray-400 shrink-0 transition-transform duration-200 ${
            open ? 'rotate-180 text-amber-500 dark:text-amber-400' : ''
          }`}
        />
      </button>

      {/* Dropdown Popover */}
      {open && (
        <div className="absolute z-50 mt-1.5 w-72 sm:w-80 rounded-xl bg-white dark:bg-gray-950/95 backdrop-blur-md border border-slate-200 dark:border-gray-800 shadow-2xl p-2 animate-in fade-in zoom-in-95 duration-100">
          {/* Search Box */}
          <div className="relative mb-2">
            <Search size={13} className="absolute left-2.5 top-2.5 text-slate-400 dark:text-gray-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('ui.search_machine_ph', 'Buscar hostname, IP, usuário...')}
              className="w-full bg-slate-50 dark:bg-gray-900 border border-slate-300 dark:border-gray-700/80 rounded-lg pl-8 pr-7 py-1.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 focus:outline-none focus:border-amber-500"
            />
            {search && (
              <button
                onClick={() => setSearch('')}
                className="absolute right-2 top-2 text-slate-400 dark:text-gray-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {/* Status Quick Filters */}
          <div className="flex items-center gap-1 mb-2 px-0.5">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`px-2 py-0.5 text-[10px] rounded-md font-medium transition-colors ${
                statusFilter === 'all'
                  ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 font-semibold'
                  : 'text-slate-600 dark:text-gray-400 hover:bg-slate-100 dark:hover:bg-gray-800'
              }`}
            >
              {t('ui.all_short', 'Todas')} ({items.length})
            </button>
            {onlineCount > 0 && (
              <button
                type="button"
                onClick={() => setStatusFilter('online')}
                className={`px-2 py-0.5 text-[10px] rounded-md font-medium transition-colors flex items-center gap-1 ${
                  statusFilter === 'online'
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 font-semibold'
                    : 'text-slate-600 dark:text-gray-400 hover:bg-slate-100 dark:hover:bg-gray-800'
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400" />
                Online ({onlineCount})
              </button>
            )}
            {offlineCount > 0 && (
              <button
                type="button"
                onClick={() => setStatusFilter('offline')}
                className={`px-2 py-0.5 text-[10px] rounded-md font-medium transition-colors flex items-center gap-1 ${
                  statusFilter === 'offline'
                    ? 'bg-slate-200 dark:bg-gray-700/50 text-slate-700 dark:text-gray-300 border border-slate-300 dark:border-gray-600 font-semibold'
                    : 'text-slate-600 dark:text-gray-400 hover:bg-slate-100 dark:hover:bg-gray-800'
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-slate-400 dark:bg-gray-500" />
                Offline ({offlineCount})
              </button>
            )}
          </div>

          {/* List Options */}
          <div className="max-h-56 overflow-y-auto space-y-0.5 pr-1 scrollbar-thin scrollbar-thumb-slate-300 dark:scrollbar-thumb-gray-800">
            {showAllOption && (
              <button
                type="button"
                onClick={() => {
                  onChange('all');
                  setOpen(false);
                }}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                  value === 'all'
                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 font-bold'
                    : 'text-slate-700 dark:text-gray-300 hover:bg-slate-100 dark:hover:bg-gray-900'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Monitor size={13} className="text-amber-500 dark:text-amber-400/80" />
                  <span>{activeAllLabel}</span>
                </div>
                {value === 'all' && <Check size={13} className="text-amber-500 dark:text-amber-400" />}
              </button>
            )}

            {filtered.length === 0 ? (
              <div className="py-4 text-center text-xs text-slate-400 dark:text-gray-500">
                {t('ui.no_machines_found', 'Nenhuma máquina encontrada')}
              </div>
            ) : (
              filtered.map((item) => {
                const isSelected = value === item.id || value === item.hostname;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onChange(item.id);
                      setOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors text-left ${
                      isSelected
                        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 font-bold'
                        : 'text-slate-700 dark:text-gray-300 hover:bg-slate-100 dark:hover:bg-gray-900'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      {item.status ? (
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            item.status === 'online' ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-slate-400 dark:bg-gray-600'
                          }`}
                        />
                      ) : (
                        <Monitor size={12} className="text-slate-400 dark:text-gray-500 shrink-0" />
                      )}
                      <div className="truncate">
                        <span className="font-medium text-slate-900 dark:text-white">{item.hostname}</span>
                        {(item.public_ip || item.current_user) && (
                          <span className="text-[10px] text-slate-500 dark:text-gray-500 block truncate">
                            {[item.public_ip, item.current_user].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </div>
                    </div>
                    {isSelected && <Check size={13} className="text-amber-500 dark:text-amber-400 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>

          {/* Footer info */}
          <div className="mt-1.5 pt-1.5 border-t border-slate-200 dark:border-gray-800/80 text-[10px] text-slate-500 dark:text-gray-500 flex justify-between px-1">
            <span>{filtered.length} {t('ui.listed_machines', 'máquina(s) listadas')}</span>
            <span className="text-slate-400 dark:text-gray-600">Spektr RMM</span>
          </div>
        </div>
      )}
    </div>
  );
}
