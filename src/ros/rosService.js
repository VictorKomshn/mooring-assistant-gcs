import * as ROSLIB from 'roslib';
import { useAppStore } from '../store/useAppStore';

class RosService {
  constructor() {
    this.ros = null;
    this.url = 'ws://localhost:9090'; // rosbridge URL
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
      }, 5000);
    }
  }

  // Critical topics initialization method for setting up critical topics (without PixiJS)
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

    const mooredListener = new ROSLIB.Topic({
      ros: this.ros,
      name: '/is_moored',
      messageType: 'std_msgs/Bool'
    });
    mooredListener.subscribe((msg) => {
      useAppStore.getState().updateTelemetry({ isMoored: msg.data });
    });
  }

  // Command publishing in Manual Mode
  publishTwist(linearX, angularZ) {
    if (!this.ros || useAppStore.getState().connectionStatus !== 'CONNECTED') return;

    const cmdVelTopic = new ROSLIB.Topic({
      ros: this.ros,
      name: '/cmd_vel',
      messageType: 'geometry_msgs/Twist'
    });

    const twist = new {
      linear: { x: linearX, y: 0.0, z: 0.0 },
      angular: { x: 0.0, y: 0.0, z: angularZ }
    };

    cmdVelTopic.publish(twist);
  }

  publishGoalPose(x, y) {
    const status = useAppStore.getState().connectionStatus;
    
    if (!this.ros || status !== 'CONNECTED') {
      console.log(`🎯 [MOCK] Sending goal: X = ${x.toFixed(2)}m, Y = ${y.toFixed(2)}m`);
      return;
    }

    const goalTopic = new ROSLIB.Topic({
      ros: this.ros,
      name: '/goal_pose',
      messageType: 'geometry_msgs/PoseStamped'
    });

    const goalMsg = {
      header: {
        frame_id: 'map',
        stamp: { secs: 0, nsecs: 0 } // In real ROS this is set to the current time
      },
      pose: {
        position: { x: x, y: y, z: 0.0 },
        // Neutral orientation (quaternion [0,0,0,1] = looking along X)
        orientation: { x: 0.0, y: 0.0, z: 0.0, w: 1.0 } 
      }
    };

    goalTopic.publish(goalMsg);
    console.log(`✅ Goal sent to ROS: X=${x.toFixed(2)}, Y=${y.toFixed(2)}`);
  }
}

// Class Singleton
export const rosService = new RosService();
