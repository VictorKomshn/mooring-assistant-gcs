import * as ROSLIB from 'roslib';
import { useAppStore } from '../store/useAppStore';

class RosService {
  constructor() {
    this.ros = null;
    this.url = 'ws://localhost:9090'; // URL твоего rosbridge
    this.reconnectTimer = null;
  }

  connect() {
    const { setConnectionStatus } = useAppStore.getState();
    setConnectionStatus('CONNECTING');

    this.ros = new ROSLIB.Ros({
      url: this.url
    });

    this.ros.on('connection', () => {
      console.log('✅ Connected to ROS Bridge');
      setConnectionStatus('CONNECTED');
      if (this.reconnectTimer) clearInterval(this.reconnectTimer);
      
      this.setupCoreSubscribers();
    });

    this.ros.on('error', (error) => {
      console.error('❌ ROS Connection Error:', error);
      setConnectionStatus('ERROR');
    });

    this.ros.on('close', () => {
      console.warn('⚠️ Connection to ROS closed. Attempting to reconnect...');
      setConnectionStatus('DISCONNECTED');
      this.attemptReconnect();
    });
  }

  attemptReconnect() {
    if (!this.reconnectTimer) {
      this.reconnectTimer = setInterval(() => {
        const { connectionStatus } = useAppStore.getState();
        if (connectionStatus === 'DISCONNECTED' || connectionStatus === 'ERROR') {
          this.connect();
        }
      }, 5000); // Пробуем переподключиться каждые 5 секунд
    }
  }

  // Метод для инициализации критически важных топиков (без PixiJS)
  setupCoreSubscribers() {
    const { triggerReplanAlert } = useAppStore.getState();

    // Слушаем триггер застревания TEB Local Planner
    const replanSub = new ROSLIB.Topic({
      ros: this.ros,
      name: '/replan_request',
      messageType: 'std_msgs/Empty'
    });

    replanSub.subscribe(() => {
      console.warn('⚠️ Local Planner stuck! Replan requested.');
      triggerReplanAlert();
    });
  }

  // Публикация команд в Manual Mode
  publishTwist(linearX, angularZ) {
    if (!this.ros || useAppStore.getState().connectionStatus !== 'CONNECTED') return;

    const cmdVelTopic = new ROSLIB.Topic({
      ros: this.ros,
      name: '/cmd_vel',
      messageType: 'geometry_msgs/Twist'
    });

    const twist = new ROSLIB.Message({
      linear: { x: linearX, y: 0.0, z: 0.0 },
      angular: { x: 0.0, y: 0.0, z: angularZ }
    });

    cmdVelTopic.publish(twist);
  }

  publishGoalPose(x, y) {
    const status = useAppStore.getState().connectionStatus;
    
    // Если мы в режиме MOCK или отключены, просто логируем
    if (!this.ros || status !== 'CONNECTED') {
      console.log(`🎯 [MOCK] Отправка цели: X = ${x.toFixed(2)}m, Y = ${y.toFixed(2)}m`);
      return;
    }

    const goalTopic = new ROSLIB.Topic({
      ros: this.ros,
      name: '/goal_pose',
      messageType: 'geometry_msgs/PoseStamped'
    });

    const goalMsg = new ROSLIB.Message({
      header: {
        frame_id: 'map',
        stamp: { secs: 0, nsecs: 0 } // В реальном ROS тут ставится текущее время
      },
      pose: {
        position: { x: x, y: y, z: 0.0 },
        // Задаем нейтральную ориентацию (кватернион [0,0,0,1] = смотрим прямо по X)
        orientation: { x: 0.0, y: 0.0, z: 0.0, w: 1.0 } 
      }
    });

    goalTopic.publish(goalMsg);
    console.log(`✅ Цель отправлена в ROS: X=${x.toFixed(2)}, Y=${y.toFixed(2)}`);
  }
}

// Экспортируем единственный экземпляр класса (Singleton)
export const rosService = new RosService();