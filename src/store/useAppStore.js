import { create } from 'zustand';

export const useAppStore = create((set) => ({
  connectionStatus: 'DISCONNECTED', // 'DISCONNECTED', 'CONNECTING', 'CONNECTED', 'ERROR', 'MOCK'
  mode: 'AUTONOMOUS',               // 'AUTONOMOUS' или 'MANUAL'
  isCameraLocked: true,             // Следить ли за лодкой на карте
  showHeatmap: true, // Включено по умолчанию
  isSettingsOpen: false,
  
  // 2. Телеметрия (обновляется из ROS)
  telemetry: {
    x: 0,
    y: 0,
    heading: 0, 
    linearSpeed: 0,
    angularSpeed: 0,
    replanAlert: false, // Флаг для /replan_request
  },

  // 3. Экшены для изменения состояния
  setConnectionStatus: (status) => set({ connectionStatus: status }),

  toggleHeatmap: () => set((state) => ({ showHeatmap: !state.showHeatmap })),

  setSettingsOpen: (isOpen) => set({ isSettingsOpen: isOpen }),

  setMode: (newMode) => set({ mode: newMode }),
  
  toggleCameraLock: () => set((state) => ({ isCameraLocked: !state.isCameraLocked })),
  
  updateTelemetry: (data) => set((state) => ({
    telemetry: { ...state.telemetry, ...data }
  })),

  triggerReplanAlert: () => {
    set((state) => ({ telemetry: { ...state.telemetry, replanAlert: true } }));
    // Сбрасываем алерт через 3 секунды
    setTimeout(() => {
      set((state) => ({ telemetry: { ...state.telemetry, replanAlert: false } }));
    }, 3000);
  }
}));