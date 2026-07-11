import { create } from 'zustand';

export const useAppStore = create((set) => ({
  connectionStatus: 'DISCONNECTED', // 'DISCONNECTED', 'CONNECTING', 'CONNECTED', 'ERROR', 'MOCK'
  mode: 'AUTONOMOUS',               // 'AUTONOMOUS' или 'MANUAL'
  isCameraLocked: true,
  showHeatmap: true,
  isSettingsOpen: false,
  isMoored: false,
  
  // 2. Telemetry (Updated from ROS)
  telemetry: {
    x: 0,
    y: 0,
    heading: 0,
    linearSpeed: 0,
    angularSpeed: 0,
    replanAlert: false,
  },

  // 3. Actions to change state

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
    setTimeout(() => {
      set((state) => ({ telemetry: { ...state.telemetry, replanAlert: false } }));
    }, 3000);
  }
}));