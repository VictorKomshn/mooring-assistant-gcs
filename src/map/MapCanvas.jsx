import React, { useEffect, useRef } from 'react';
import * as PIXI from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import * as ROSLIB from 'roslib';
import { useAppStore } from '../store/useAppStore';
import { rosService } from '../ros/rosService';
import { USE_MOCK } from '../App';

const SCALE = 50;

export const MapCanvas = () => {
  const canvasRef = useRef(null);
  const appRef = useRef(null);
  const rosTimerRef = useRef(null);

  useEffect(() => {
    // === 1. PIXI Init ===
    const app = new PIXI.Application({
      width: window.innerWidth,
      height: window.innerHeight,
      backgroundColor: 0x121212,
      antialias: true,
      resolution: window.devicePixelRatio || 1,
      autoDensity: true,
    });
    
    app.view.style.display = 'block';
    app.view.style.width = '100vw';
    app.view.style.height = '100vh';
    canvasRef.current.appendChild(app.view);
    appRef.current = app;

    const viewport = new Viewport({
      screenWidth: window.innerWidth,
      screenHeight: window.innerHeight,
      worldWidth: 5000,
      worldHeight: 5000,
      events: app.renderer.events
    });
    app.stage.addChild(viewport);
    viewport.drag().pinch().wheel();

    // === 2. Layers (Z-Index sort) ===
    const layerMap = new PIXI.Container();
    const layerHeatmap = new PIXI.Container();
    const layerDock = new PIXI.Container();
    const layerGlobalPath = new PIXI.Container();
    const layerLocalPath = new PIXI.Container();
    const layerGrid = new PIXI.Container();
    const layerObstacles = new PIXI.Container();
    const layerBoat = new PIXI.Container();
    
    
    viewport.addChild(layerMap);
    viewport.addChild(layerHeatmap);
    viewport.addChild(layerDock);
    viewport.addChild(layerGlobalPath);
    viewport.addChild(layerLocalPath);
    viewport.addChild(layerGrid);
    viewport.addChild(layerObstacles);
    viewport.addChild(layerBoat);

    const dockGraphic = new PIXI.Graphics();
    layerDock.addChild(dockGraphic);

    const globalPathGraphic = new PIXI.Graphics();
    layerGlobalPath.addChild(globalPathGraphic);

    const localPathGraphic = new PIXI.Graphics();
    layerLocalPath.addChild(localPathGraphic);

    const grid = new PIXI.Graphics();

    grid.lineStyle(1, 0x333333, 0.5);
    for (let i = -100; i <= 100; i++) {
      grid.moveTo(i * SCALE * 5, -5000).lineTo(i * SCALE * 5, 5000);
      grid.moveTo(-5000, i * SCALE * 5).lineTo(5000, i * SCALE * 5);
    }

    layerGrid.addChild(grid);

    // Sprites
    const mapSprite = new PIXI.Sprite();
    mapSprite.anchor.set(0, 1);
    layerMap.addChild(mapSprite);

    const heatmapSprite = new PIXI.Sprite(); heatmapSprite.anchor.set(0, 1); layerHeatmap.addChild(heatmapSprite);

    // Markers
    const targetMarker = new PIXI.Graphics();

    targetMarker.lineStyle(2, 0x10b981).drawCircle(0, 0, 10);
    targetMarker.moveTo(-15, 0).lineTo(15, 0);
    targetMarker.moveTo(0, -15).lineTo(0, 15);
    targetMarker.visible = false;
    layerGrid.addChild(targetMarker);

    const boatMarker = new PIXI.Graphics();
    boatMarker.beginFill(0x2563eb).lineStyle(2, 0xffffff, 0.8);
    boatMarker.drawPolygon([-10, 15, 10, 15, 10, -10, 0, -20, -10, -10]);
    boatMarker.endFill();
    layerBoat.addChild(boatMarker);

    viewport.moveCenter(0, 0);

    // === CLICK HANDLER ===
    viewport.on('clicked', (e) => {
      if (useAppStore.getState().mode !== 'AUTONOMOUS') return;
      const worldPos = e.world;
      const rosX = worldPos.x / SCALE;
      const rosY = -worldPos.y / SCALE;
      
      rosService.publishGoalPose(rosX, rosY);
      targetMarker.x = worldPos.x;
      targetMarker.y = worldPos.y;
      targetMarker.visible = true;
    });

    // === 4. Dynamic Objects (Local state Pixi) ===
    // Saved by ID: { graphics: PIXI.Graphics, lastSeen: number }
    const dynamicObstaclesPool = new Map(); 

    const updateDynamicObstacles = (tracks) => {
      const now = Date.now();
      
      tracks.forEach(track => {
        let obs = dynamicObstaclesPool.get(track.id);
        
        // Если объект новый — создаем
        if (!obs) {
          const graphics = new PIXI.Graphics();
          layerObstacles.addChild(graphics);
          obs = { graphics };
          dynamicObstaclesPool.set(track.id, obs);
        }

        obs.lastSeen = now;
        
        // Рисуем: Красный круг + Вектор скорости (удлиняем вектор для наглядности x3)
        obs.graphics.clear();
        obs.graphics.beginFill(0xef4444, 0.6); // Полупрозрачный красный
        obs.graphics.lineStyle(1, 0xff0000, 1);
        obs.graphics.drawCircle(0, 0, 8); // Радиус препятствия
        obs.graphics.endFill();
        
        // Рисуем вектор скорости (Линия)
        const vX_px = track.vx * SCALE * 3;
        const vY_px = -track.vy * SCALE * 3;
        obs.graphics.lineStyle(2, 0xf87171, 1);
        obs.graphics.moveTo(0, 0).lineTo(vX_px, vY_px);

        // Позиционируем на карте
        obs.graphics.x = track.x * SCALE;
        obs.graphics.y = -track.y * SCALE;
      });

      // Удаляем те, которые пропали с радаров (не обновлялись больше 500мс)
      for (const [id, obs] of dynamicObstaclesPool.entries()) {
        if (now - obs.lastSeen > 500) {
          layerObstacles.removeChild(obs.graphics);
          obs.graphics.destroy();
          dynamicObstaclesPool.delete(id);
        }
      }
    };

    let lastUiUpdateTime = 0;
    let mockInterval = null;
    let rosSubs = [];

    const drawGaussian = (ctx, x, y, radius) => {
      const grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
      grad.addColorStop(0, 'rgba(255, 0, 0, 0.8)');       // Центр (Красный - 100)
      grad.addColorStop(0.3, 'rgba(255, 255, 0, 0.6)');   // Желтый
      grad.addColorStop(0.6, 'rgba(0, 255, 0, 0.3)');     // Зеленый
      grad.addColorStop(1, 'rgba(0, 0, 255, 0)');         // Края (Синий/Прозрачный вода - 0)
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI*2);
      ctx.fillStyle = grad;
      ctx.fill();
    };

    const drawElongatedGaussian = (ctx, x, y, radius, vx, vy) => {
      ctx.save();
      ctx.translate(x, y);

      const angle = Math.atan2(-vy, vx);
      const speed = Math.sqrt(vx * vx + vy * vy);
      ctx.rotate(angle);

      const stretchX = 1 + speed * 0.8; 
      ctx.scale(stretchX, 1);

      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
      grad.addColorStop(0, 'rgba(255, 0, 0, 0.8)');
      grad.addColorStop(0.3, 'rgba(255, 255, 0, 0.6)');
      grad.addColorStop(0.6, 'rgba(0, 255, 0, 0.3)');
      grad.addColorStop(1, 'rgba(0, 0, 255, 0)');
      
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI*2);
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.restore();
    };

    const drawPath = (graphic, pathMsg, color, thickness, alpha = 1) => {
      graphic.clear();
      if (!pathMsg || !pathMsg.poses || pathMsg.poses.length < 2) return;

      graphic.lineStyle(thickness, color, alpha);
      
      const startPos = pathMsg.poses[0].pose.position;
      graphic.moveTo(startPos.x * SCALE, -startPos.y * SCALE);

      for (let i = 1; i < pathMsg.poses.length; i++) {
        const p = pathMsg.poses[i].pose.position;
        graphic.lineTo(p.x * SCALE, -p.y * SCALE);
      }
    };

    const drawRotatedRect = (graphics, px, py, sx, sy, yaw, color, alpha) => {
      graphics.beginFill(color, alpha);
      const hw = sx / 2;
      const hh = sy / 2;
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);

      const rotate = (x, y) => ({
        x: px + x * cos - y * sin,
        y: py + x * sin + y * cos
      });

      const p1 = rotate(hw, hh);
      const p2 = rotate(hw, -hh);
      const p3 = rotate(-hw, -hh);
      const p4 = rotate(-hw, hh);

      graphics.drawPolygon([p1.x, p1.y, p2.x, p2.y, p3.x, p3.y, p4.x, p4.y]);
      graphics.endFill();
    };

    // === 5. Subs and mock data ===
    if (USE_MOCK) {
      let time = 0;
      
      // 1. Генерация фейковой статической карты (Береговая линия и Остров)
      const mockCanvas = document.createElement('canvas');
      mockCanvas.width = 100;
      mockCanvas.height = 100;
      const ctx = mockCanvas.getContext('2d');
      ctx.fillStyle = 'rgba(255, 255, 255, 0.8)'; // Белый цвет = Препятствие
      ctx.fillRect(0, 0, 100, 20); // Прямой берег сверху
      ctx.beginPath(); ctx.arc(80, 80, 15, 0, Math.PI * 2); ctx.fill(); // Круглый остров внизу
      
      mapSprite.texture = PIXI.Texture.from(mockCanvas);
      mapSprite.scale.set(SCALE); 
      mapSprite.position.set(-50 * SCALE, 50 * SCALE); // Центрируем

      // ====================================================================
      // 2. ГЕНЕРАЦИЯ ИДЕАЛЬНОЙ СТАТИЧЕСКОЙ ГАУССИАНЫ (Distance Transform)
      // ====================================================================
      const staticApfCanvas = document.createElement('canvas');
      staticApfCanvas.width = 100; staticApfCanvas.height = 100;
      const apfCtx = staticApfCanvas.getContext('2d');
      
      const imgData = ctx.getImageData(0, 0, 100, 100);
      const apfData = apfCtx.createImageData(100, 100);
      
      // А. Собираем координаты всех пикселей препятствий
      const obstacles = [];
      for (let y = 0; y < 100; y++) {
        for (let x = 0; x < 100; x++) {
          const alpha = imgData.data[(y * 100 + x) * 4 + 3];
          if (alpha > 128) obstacles.push({x, y});
        }
      }

      // Б. Для каждого пикселя карты ищем расстояние до ближайшего препятствия
      const MAX_DIST = 20; // Радиус поля отталкивания в метрах
      for (let y = 0; y < 100; y++) {
        for (let x = 0; x < 100; x++) {
          let minDist = MAX_DIST;
          for (let i = 0; i < obstacles.length; i++) {
            const dist = Math.sqrt((x - obstacles[i].x)**2 + (y - obstacles[i].y)**2);
            if (dist < minDist) minDist = dist;
          }

          // В. Закрашиваем пиксель по шкале Heatmap (Jet), если он близко к препятствию
          if (minDist < MAX_DIST) {
            const t = 1 - (minDist / MAX_DIST); // 1 = препятствие, 0 = вода
            let r=0, g=0, b=0, a=0;
            
            if (t < 0.25) { r=0; g=t*4*255; b=255; }
            else if (t < 0.5) { r=0; g=255; b=(0.5-t)*4*255; }
            else if (t < 0.75) { r=(t-0.5)*4*255; g=255; b=0; }
            else { r=255; g=(1.0-t)*4*255; b=0; }
            a = t * 180; // Полупрозрачность

            const idx = (y * 100 + x) * 4;
            apfData.data[idx] = r; apfData.data[idx+1] = g; 
            apfData.data[idx+2] = b; apfData.data[idx+3] = a;
          }
        }
      }
      apfCtx.putImageData(apfData, 0, 0);
      // ====================================================================

      // 3. Холст для финального композитинга слоев Гауссианы
      const hmCanvas = document.createElement('canvas');
      hmCanvas.width = 100; hmCanvas.height = 100;
      const hmCtx = hmCanvas.getContext('2d');
      heatmapSprite.texture = PIXI.Texture.from(hmCanvas);
      heatmapSprite.scale.set(SCALE); heatmapSprite.position.set(-50 * SCALE, 50 * SCALE);

      // Игровой цикл Mock-режима
      mockInterval = setInterval(() => {
        time += 0.02;
        heatmapSprite.visible = useAppStore.getState().showHeatmap;

        // Движение лодки
        const posX = Math.cos(time) * 15;
        const posY = Math.sin(time) * 15;
        let rawYaw = time + Math.PI / 2;
        const yaw = Math.atan2(Math.sin(rawYaw), Math.cos(rawYaw));

        boatMarker.x = posX * SCALE; boatMarker.y = -posY * SCALE; boatMarker.rotation = -yaw + Math.PI / 2;
        if (useAppStore.getState().isCameraLocked) viewport.moveCenter(boatMarker.x, boatMarker.y);

        // Динамические препятствия
        const mockTracks = [
          { id: 1, x: posX + 10, y: posY + Math.sin(time*5)*5, vx: 0, vy: Math.cos(time*5) },
          { id: 2, x: 20 - (time % 10)*4, y: 5, vx: -2, vy: 0 }
        ];
        updateDynamicObstacles(mockTracks);

        // --- ДИНАМИЧЕСКАЯ ОТРИСОВКА ГАУССИАНЫ ---
        if (heatmapSprite.visible) {
          hmCtx.clearRect(0, 0, 100, 100);
          
          // А. Отрисовываем идеально просчитанную статику (Берег и Остров)
          hmCtx.drawImage(staticApfCanvas, 0, 0);
          
          // Б. Поверх рисуем вытянутые гауссианы динамических препятствий
          mockTracks.forEach(t => {
            drawElongatedGaussian(hmCtx, t.x + 50, 50 - t.y, 15, t.vx, t.vy);
          });
          
          heatmapSprite.texture.update();
        }

        if (targetMarker.visible) {
            const mockGlobalPath = {
                poses: [
                    { pose: { position: { x: posX, y: posY } } },
                    { pose: { position: { x: targetMarker.x / SCALE, y: -targetMarker.y / SCALE } } }
                ]
            };
            drawPath(globalPathGraphic, mockGlobalPath, 0x10b981, 2, 0.5);
            
            // Эмуляция Локального пути (плавная кривая/дуга)
            // Рисуем простую кривую Безье через 10 точек
            const tX = targetMarker.x / SCALE;
            const tY = -targetMarker.y / SCALE;
            const poses = [];
            for(let i=0; i<=10; i++) {
                const ratio = i / 10;
                // Добавляем небольшое "искривление" в середине для вида TEB
                const curve = Math.sin(ratio * Math.PI) * 2; 
                poses.push({
                    pose: {
                        position: {
                            x: posX + (tX - posX) * ratio + curve,
                            y: posY + (tY - posY) * ratio + curve
                        }
                    }
                });
            }
            drawPath(localPathGraphic, { poses }, 0x3b82f6, 4, 1);

            dockGraphic.clear();
            const mockYaw = Math.PI / 4; 
            const entranceX = tX - 2.5 * Math.cos(mockYaw);
            const entranceY = tY - 2.5 * Math.sin(mockYaw);
            
            // Area (Синяя парковка)
            const areaX = entranceX + 1.25 * Math.cos(mockYaw);
            const areaY = entranceY + 1.25 * Math.sin(mockYaw);
            drawRotatedRect(dockGraphic, areaX * SCALE, -areaY * SCALE, 2.5 * SCALE, 2.5 * SCALE, -mockYaw, 0x0080ff, 0.3);
            
            // Gate (Зеленые ворота)
            drawRotatedRect(dockGraphic, entranceX * SCALE, -entranceY * SCALE, 0.2 * SCALE, 2.5 * SCALE, -mockYaw, 0x00ff00, 0.8);
        }

        const now = Date.now();
        if (now - lastUiUpdateTime > 100) {
          useAppStore.getState().updateTelemetry({
            x: posX, y: posY, heading: yaw, linearSpeed: 1.5, angularSpeed: 0.1,
          });
          lastUiUpdateTime = now;
        }
      }, 33);
    } else {
      // --- РЕАЛЬНЫЙ ROS MODE ---
      
      // Создаем постоянные холсты для карт один раз, чтобы избежать пересоздания памяти
      const rosMapCanvas = document.createElement('canvas');
      const rosHeatmapCanvas = document.createElement('canvas');
      
      // Сразу инициализируем их пустыми текстурами
      mapSprite.texture = PIXI.Texture.from(rosMapCanvas);
      heatmapSprite.texture = PIXI.Texture.from(rosHeatmapCanvas);

      // Локальный буфер для хранения САМЫХ СВЕЖИХ данных из ROS
      // Это спасет от асинхронной тряски экрана
      const rosState = {
        boatX: 0,
        boatY: 0,
        boatYaw: 0,
        linearSpeed: 0,
        needsTelemetryUpdate: false
      };

      const checkRosInterval = () => {
        if (rosService.ros && useAppStore.getState().connectionStatus === 'CONNECTED') {
          if (rosTimerRef.current) {
            clearInterval(rosTimerRef.current);
            rosTimerRef.current = null;
          }
          
          console.log("📡 Успешное подключение! Инициализация подписок ROS 2...");
          
          // 1. Подписка на APF (Gaussian Field)
          const apfSub = new ROSLIB.Topic({ ros: rosService.ros, name: '/apf_gaussian_field', messageType: 'nav_msgs/OccupancyGrid' });
          apfSub.subscribe((grid) => {
            heatmapSprite.visible = useAppStore.getState().showHeatmap;
            if (!heatmapSprite.visible) return;

            const width = grid.info.width; const height = grid.info.height;
            
            // Динамически меняем размер существующего холста, если сетка изменилась
            if (rosHeatmapCanvas.width !== width || rosHeatmapCanvas.height !== height) {
              rosHeatmapCanvas.width = width; rosHeatmapCanvas.height = height;
            }

            const ctx = rosHeatmapCanvas.getContext('2d');
            const imgData = ctx.createImageData(width, height);

            // for (let i = 0; i < grid.data.length; i++) {
            //   const val = grid.data[i];
            //   let r=0, g=0, b=0, a=0;
            //   if (val > 0) {
            //     const t = val / 100;
            //     if (t < 0.25) { r=0; g=t*4*255; b=255; }
            //     else if (t < 0.5) { r=0; g=255; b=(0.5-t)*4*255; }
            //     else if (t < 0.75) { r=(t-0.5)*4*255; g=255; b=0; }
            //     else { r=255; g=(1.0-t)*4*255; b=0; }
            //     a = t * 180;
            //   }
            //   const idx = i * 4;
            //   imgData.data[idx] = r; imgData.data[idx+1] = g; imgData.data[idx+2] = b; imgData.data[idx+3] = a;
            // }
            for (let y = 0; y < height; y++) {
              for (let x = 0; x < width; x++) {
                const rosIdx = y * width + x;
                const canvasY = height - 1 - y; // Переворачиваем Y
                const canvasIdx = (canvasY * width + x) * 4;

                const val = grid.data[rosIdx];
                let r=0, g=0, b=0, a=0;
                
                if (val > 0) {
                  const t = val / 100;
                  if (t < 0.25) { r=0; g=t*4*255; b=255; }
                  else if (t < 0.5) { r=0; g=255; b=(0.5-t)*4*255; }
                  else if (t < 0.75) { r=(t-0.5)*4*255; g=255; b=0; }
                  else { r=255; g=(1.0-t)*4*255; b=0; }
                  a = t * 180;
                }

                imgData.data[canvasIdx] = r; 
                imgData.data[canvasIdx+1] = g; 
                imgData.data[canvasIdx+2] = b; 
                imgData.data[canvasIdx+3] = a;
              }
            }
            ctx.putImageData(imgData, 0, 0);

            // МАГИЯ: Просто отправляем измененные пиксели в видеокарту без пересоздания текстуры
            heatmapSprite.texture.update();

            heatmapSprite.scale.set(grid.info.resolution * SCALE); 
            heatmapSprite.position.set(grid.info.origin.position.x * SCALE, -grid.info.origin.position.y * SCALE);
          });

          // 2. Подписка на Одометрию (Только собираем данные, не двигаем экран здесь!)
          const odomSub = new ROSLIB.Topic({ ros: rosService.ros, name: '/odom', messageType: 'nav_msgs/Odometry' });
          odomSub.subscribe((msg) => {
            rosState.boatX = msg.pose.pose.position.x * SCALE;
            rosState.boatY = -msg.pose.pose.position.y * SCALE;
            
            const q = msg.pose.pose.orientation;
            rosState.boatYaw = -Math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z)) + Math.PI / 2;
            rosState.linearSpeed = msg.twist.twist.linear.x;
            rosState.needsTelemetryUpdate = true;
          });

          // 3. Подписка на Динамические препятствия
          const trackSub = new ROSLIB.Topic({ ros: rosService.ros, name: '/dynamic_obstacles', messageType: 'boat_perception/TrackArray'});
          trackSub.subscribe((msg) => {
            updateDynamicObstacles(msg.tracks);
          });

          // 4. Подписка на Статическую карту (OccupancyGrid)
          const mapSub = new ROSLIB.Topic({ ros: rosService.ros, name: '/boat_map_2d', messageType: 'nav_msgs/OccupancyGrid', qos: {                // Явное указание QoS для rosbridge
            reliability: 'best_effort',
            durability: 'volatile'
          }});
          mapSub.subscribe((grid) => {
            const width = grid.info.width; const height = grid.info.height;

            if (rosMapCanvas.width !== width || rosMapCanvas.height !== height) {
              rosMapCanvas.width = width; rosMapCanvas.height = height;
            }

            const ctx = rosMapCanvas.getContext('2d');
            const imgData = ctx.createImageData(width, height);

            // for (let i = 0; i < grid.data.length; i++) {
            //   const val = grid.data[i];
            //   let r=0, g=0, b=0, a=0;
            //   if (val === 100) { r=255; g=255; b=255; a=255; }
            //   else if (val === 0) { r=0; g=0; b=0; a=0; }
            //   else if (val === -1) { r=100; g=100; b=100; a=150; }
            //   else { r = 255; g = 255 - val*2.5; b = 0; a = 200; }
            //   const idx = i * 4;
            //   imgData.data[idx] = r; imgData.data[idx+1] = g; imgData.data[idx+2] = b; imgData.data[idx+3] = a;
            // }
            for (let y = 0; y < height; y++) {
              for (let x = 0; x < width; x++) {
                const rosIdx = y * width + x;
                
                // МАГИЯ: Переворачиваем координату Y для Canvas
                const canvasY = height - 1 - y; 
                const canvasIdx = (canvasY * width + x) * 4;

                const val = grid.data[rosIdx];
                let r=0, g=0, b=0, a=0;
                
                if (val === 100) { r=255; g=255; b=255; a=255; }
                else if (val === 0) { r=0; g=0; b=0; a=0; }
                else if (val === -1) { r=100; g=100; b=100; a=150; }
                else { r = 255; g = 255 - val*2.5; b = 0; a = 200; }

                imgData.data[canvasIdx] = r; 
                imgData.data[canvasIdx+1] = g; 
                imgData.data[canvasIdx+2] = b; 
                imgData.data[canvasIdx+3] = a;
              }
            }
            ctx.putImageData(imgData, 0, 0);
            
            // Обновляем текстуру карты плавно
            mapSprite.texture.update();

            mapSprite.scale.set(grid.info.resolution * SCALE); 
            mapSprite.position.set(grid.info.origin.position.x * SCALE, -grid.info.origin.position.y * SCALE);
          });

          // 5. Глобальный путь (A*)
          const globalPathSub = new ROSLIB.Topic({ ros: rosService.ros, name: '/boat_global_path', messageType: 'nav_msgs/Path' });
          globalPathSub.subscribe((msg) => {
            drawPath(globalPathGraphic, msg, 0x10b981, 2, 0.6);
          });

          // 6. Локальная траектория (TEB)
          const localPathSub = new ROSLIB.Topic({ ros: rosService.ros, name: '/boat_local_path', messageType: 'nav_msgs/Path' });
          localPathSub.subscribe((msg) => {
            drawPath(localPathGraphic, msg, 0x3b82f6, 4, 0.8);
          });

          // 7. Оптимизированная цель (Refined Goal от PCA)
          const optGoalSub = new ROSLIB.Topic({ ros: rosService.ros, name: '/optimized_goal_pose', messageType: 'geometry_msgs/msg/PoseStamped' });
          optGoalSub.subscribe((msg) => {
            // Перемещаем маркер в ту точку, которую рассчитал GlobalPlanner
            targetMarker.x = msg.pose.position.x * SCALE;
            targetMarker.y = -msg.pose.position.y * SCALE;
            targetMarker.visible = true;
          });

          // 8. Визуализация геометрии дока (Прямо из RViz MarkerArray)
          const dockVizSub = new ROSLIB.Topic({ ros: rosService.ros, name: '/dock_viz', messageType: 'visualization_msgs/MarkerArray' });
          dockVizSub.subscribe((msg) => {
            dockGraphic.clear();
            msg.markers.forEach(marker => {
              if (marker.action === 2 || marker.action === 3) return; // DELETE или DELETEALL
              if (marker.type !== 1) return; // Отрисовываем только CUBE

              const q = marker.pose.orientation;
              const rosYaw = 2 * Math.atan2(q.z, q.w);
              const pixiYaw = -rosYaw; // Инвертируем Y для PIXI
              
              const px = marker.pose.position.x * SCALE;
              const py = -marker.pose.position.y * SCALE;
              const sx = marker.scale.x * SCALE; 
              const sy = marker.scale.y * SCALE;

              // Конвертация цвета из 0..1 Float в 0xRRGGBB Hex
              const color = (Math.round(marker.color.r * 255) << 16) | 
                            (Math.round(marker.color.g * 255) << 8) | 
                            (Math.round(marker.color.b * 255));
              
              drawRotatedRect(dockGraphic, px, py, sx, sy, pixiYaw, color, marker.color.a);
            });
          });

          rosSubs.push(odomSub, trackSub, mapSub, globalPathSub, localPathSub, apfSub, optGoalSub, dockVizSub);
        }
      };

      rosTimerRef.current = setInterval(checkRosInterval, 50);

      //  ====================================================================
      //  ГЛАВНЫЙ ИГРОВОЙ ЦИКЛ РЕНДЕРА (PIXI TICKER)
      //  Он выполняется синхронно с монитором и убирает всю тряску
      // ====================================================================
      app.ticker.add(() => {
        if (!boatMarker || boatMarker.destroyed || !boatMarker.transform) return;

        // Применяем координаты лодки синхронно с кадрами видеокарты
        boatMarker.x = rosState.boatX;
        boatMarker.y = rosState.boatY;
        boatMarker.rotation = rosState.boatYaw;

        // Двигаем камеру плавно за лодкой, если включен замок
        if (useAppStore.getState().isCameraLocked) {
          viewport.moveCenter(boatMarker.x, boatMarker.y);
        }

        // Обновляем телеметрию в левой панели без фанатизма (раз в 100мс)
        const now = Date.now();
        if (rosState.needsTelemetryUpdate && now - lastUiUpdateTime > 100) {
          useAppStore.getState().updateTelemetry({
            x: rosState.boatX / SCALE,
            y: -rosState.boatY / SCALE,
            heading: -rosState.boatYaw + Math.PI / 2,
            linearSpeed: rosState.linearSpeed,
          });
          rosState.needsTelemetryUpdate = false;
          lastUiUpdateTime = now;
        }
      });
    }

    const handleResize = () => {
      app.renderer.resize(window.innerWidth, window.innerHeight);
      viewport.resize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener('resize', handleResize);

    // === ФУНКЦИЯ ОЧИСТКИ (CLEANUP) ===
    return () => {
      window.removeEventListener('resize', handleResize);
      if (mockInterval) clearInterval(mockInterval);
      
      rosSubs.forEach(sub => {
        try { sub.unsubscribe(); } catch(e) {}
      });
      
      if (rosTimerRef.current) {
        clearInterval(rosTimerRef.current);
      }
      
      if (appRef.current) {
        appRef.current.destroy(true, { children: true, texture: true, baseTexture: true });
      }
    };
  }, []);

  return (
    <div ref={canvasRef} style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', zIndex: 1 }} />
  );
};