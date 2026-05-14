import React from 'react';
import { useAppStore } from '../store/useAppStore';
import { X, Layers, Settings2 } from 'lucide-react';
import ui from '../styles/ui.module.css';

export const SettingsModal = () => {
  const { isSettingsOpen, setSettingsOpen, showHeatmap, toggleHeatmap } = useAppStore();

  // Если окно закрыто, ничего не рендерим
  if (!isSettingsOpen) return null;

  return (
    // Клик по фону (backdrop) закроет модалку
    <div className={ui.modalBackdrop} onClick={() => setSettingsOpen(false)}>
      
      {/* e.stopPropagation() предотвращает закрытие при клике на само окно */}
      <div className={ui.modalContent} onClick={(e) => e.stopPropagation()}>
        
        {/* Шапка модалки */}
        <div className={ui.modalHeader}>
          <h2 className={ui.title} style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Settings2 size={20} />
            Настройки GCS
          </h2>
          <button 
            className={ui.iconBtn} 
            style={{ background: 'transparent', border: '1px solid #444' }} 
            onClick={() => setSettingsOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        {/* Тело модалки */}
        <div className={ui.modalBody}>
          
          {/* Секция: Визуализация карты */}
          <div>
            <h3 className={ui.subtitle}>Слои Карты</h3>
            <div className={ui.settingRow}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '15px' }}>
                <Layers size={18} color="#9ca3af" />
                <span>Отображать APF Heatmap (Гауссиану)</span>
              </div>
              
              {/* Наш красивый тумблер */}
              <label className={ui.switch}>
                <input 
                  type="checkbox" 
                  checked={showHeatmap} 
                  onChange={toggleHeatmap} 
                />
                <span className={ui.slider}></span>
              </label>
            </div>
            
            {/* Сюда позже добавим тумблеры для "Показывать Global Path" и т.д. */}
          </div>

        </div>
      </div>
    </div>
  );
};