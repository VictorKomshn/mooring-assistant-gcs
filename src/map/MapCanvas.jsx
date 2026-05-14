// src/map/MapCanvas.jsx
import React, { useEffect, useRef } from 'react';
import * as PIXI from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import * as ROSLIB from 'roslib';
import { useAppStore } from '../store/useAppStore';
import { rosService } from '../ros/rosService';
import { USE_MOCK } from '../App';

const SCALE = 20;

export const MapCanvas = () => {
  const canvasRef = useRef(null);
  const appRef = useRef(null);

  useEffect(() => {
    // === 1. ИНИЦИАЛИЗАЦИЯ PIXI ===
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

    // === 2. СЛОИ (Z-Index сортировка) ===
    const layerMap = new PIXI.Container();
    const layerHeatmap = new PIXI.Container(); // Слой для Гауссианы
    const layerGrid = new PIXI.Container();
    const layerObstacles = new PIXI.Container();
    const layerBoat = new PIXI.Container();
    const layerGlobalPath = new PIXI.Container();
    const layerLocalPath = new PIXI.Container();
    
    viewport.addChild(layerMap);
    viewport.addChild(layerHeatmap);
    viewport.addChild(layerGlobalPath);
    viewport.addChild(layerLocalPath);
    viewport.addChild(layerGrid);
    viewport.addChild(layerObstacles);
    viewport.addChild(layerBoat);

    // Создаем объекты графики
    const globalPathGraphic = new PIXI.Graphics();
    layerGlobalPath.addChild(globalPathGraphic);

    const localPathGraphic = new PIXI.Graphics();
    layerLocalPath.addChild(localPathGraphic);

    // --- Отрисовка базовой визуальной сетки ---
    const grid = new PIXI.Graphics();

    grid.lineStyle(1, 0x333333, 0.5);
    for (let i = -100; i <= 100; i++) {
      grid.moveTo(i * SCALE * 5, -5000).lineTo(i * SCALE * 5, 5000);
      grid.moveTo(-5000, i * SCALE * 5).lineTo(5000, i * SCALE * 5);
    }

    layerGrid.addChild(grid);

    // --- Спрайт для OccupancyGrid (Статическая карта) ---
    const mapSprite = new PIXI.Sprite();
    mapSprite.anchor.set(0, 1); // ROS карты строятся от нижнего левого угла
    layerMap.addChild(mapSprite);

    // Heatmap sprite
    const heatmapSprite = new PIXI.Sprite(); heatmapSprite.anchor.set(0, 1); layerHeatmap.addChild(heatmapSprite);

    // --- Маркер Цели (Зеленый крест) ---
    const targetMarker = new PIXI.Graphics();

    targetMarker.lineStyle(2, 0x10b981).drawCircle(0, 0, 10);
    targetMarker.moveTo(-15, 0).lineTo(15, 0);
    targetMarker.moveTo(0, -15).lineTo(0, 15);
    targetMarker.visible = false;
    layerGrid.addChild(targetMarker);

    // --- Лодка ---
    const boat = new PIXI.Graphics();
    boat.beginFill(0x2563eb).lineStyle(2, 0xffffff, 0.8);
    boat.drawPolygon([-10, 15, 10, 15, 10, -10, 0, -20, -10, -10]);
    boat.endFill();
    layerBoat.addChild(boat);

    viewport.moveCenter(0, 0);

    // === 3. ОБРАБОТКА КЛИКА (УПРАВЛЕНИЕ) ===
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

    // === 4. ДИНАМИЧЕСКИЕ ОБЪЕКТЫ (Локальный стейт Pixi) ===
    // Храним препятствия по ID: { graphics: PIXI.Graphics, lastSeen: number }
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

    // === 5. ПОДПИСКИ ИЛИ MOCK-ДАННЫЕ ===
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

        boat.x = posX * SCALE; boat.y = -posY * SCALE; boat.rotation = -yaw + Math.PI / 2;
        if (useAppStore.getState().isCameraLocked) viewport.moveCenter(boat.x, boat.y);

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
      const checkRosInterval = setInterval(() => {
        if (rosService.ros && useAppStore.getState().connectionStatus === 'CONNECTED') {
          clearInterval(checkRosInterval);
          
            // Подписка на APF (Gaussian Field)
          const apfSub = new ROSLIB.Topic({ ros: rosService.ros, name: '/apf_gaussian_field', messageType: 'nav_msgs/OccupancyGrid' });
          apfSub.subscribe((grid) => {
            heatmapSprite.visible = useAppStore.getState().showHeatmap;
            if (!heatmapSprite.visible) return;

            const width = grid.info.width; const height = grid.info.height;
            const canvas = document.createElement('canvas');
            canvas.width = width; canvas.height = height;
            const ctx = canvas.getContext('2d');
            const imgData = ctx.createImageData(width, height);

            for (let i = 0; i < grid.data.length; i++) {
              const val = grid.data[i];
              let r=0, g=0, b=0, a=0;
              
              if (val > 0) {
                // Перевод 0-100 в Heatmap (Jet)
                const t = val / 100;
                if (t < 0.25) { r=0; g=t*4*255; b=255; }
                else if (t < 0.5) { r=0; g=255; b=(0.5-t)*4*255; }
                else if (t < 0.75) { r=(t-0.5)*4*255; g=255; b=0; }
                else { r=255; g=(1.0-t)*4*255; b=0; }
                a = t * 180; // Прозрачность усиливается к препятствию
              }

              const idx = i * 4;
              imgData.data[idx] = r; imgData.data[idx+1] = g; imgData.data[idx+2] = b; imgData.data[idx+3] = a;
            }
            ctx.putImageData(imgData, 0, 0);
            heatmapSprite.texture = PIXI.Texture.from(canvas);
            heatmapSprite.scale.set(grid.info.resolution * SCALE); 
            heatmapSprite.position.set(grid.info.origin.position.x * SCALE, -grid.info.origin.position.y * SCALE);
          });

          // Подписка на Одометрию
          const odomSub = new ROSLIB.Topic({ ros: rosService.ros, name: '/odom', messageType: 'nav_msgs/Odometry' });
          odomSub.subscribe((msg) => {
            const posX = msg.pose.pose.position.x;
            const posY = msg.pose.pose.position.y;
            const q = msg.pose.pose.orientation;
            const yaw = Math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z));

            boat.x = posX * SCALE;
            boat.y = -posY * SCALE; 
            boat.rotation = -yaw + Math.PI / 2;

            if (useAppStore.getState().isCameraLocked) viewport.moveCenter(boat.x, boat.y);

            const now = Date.now();
            if (now - lastUiUpdateTime > 100) {
              useAppStore.getState().updateTelemetry({ x: posX, y: posY, heading: yaw, linearSpeed: msg.twist.twist.linear.x });
              lastUiUpdateTime = now;
            }
          });

          // Подписка на Динамические препятствия
          const trackSub = new ROSLIB.Topic({ ros: rosService.ros, name: '/dynamic_obstacles', messageType: 'boat_perception/TrackArray' });
          trackSub.subscribe((msg) => {
            updateDynamicObstacles(msg.tracks); // Ожидаем массив tracks
          });

          // Подписка на Статическую карту (OccupancyGrid)
          const mapSub = new ROSLIB.Topic({ ros: rosService.ros, name: '/boat_map_2d', messageType: 'nav_msgs/OccupancyGrid' });
          mapSub.subscribe((grid) => {
            const width = grid.info.width;
            const height = grid.info.height;
            const res = grid.info.resolution;

            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            const imgData = ctx.createImageData(width, height);

            for (let i = 0; i < grid.data.length; i++) {
              const val = grid.data[i];
              let r=0, g=0, b=0, a=0;
              
              if (val === 100) { r=255; g=255; b=255; a=255; } // Препятствие (Белый)
              else if (val === 0) { r=0; g=0; b=0; a=0; } // Свободно (Прозрачный)
              else if (val === -1) { r=100; g=100; b=100; a=150; } // Неизвестно (Серый)
              else { r = 255; g = 255 - val*2.5; b = 0; a = 200; } // Градиент вероятности (Желто-красный)

              const idx = i * 4;
              imgData.data[idx] = r; imgData.data[idx+1] = g; imgData.data[idx+2] = b; imgData.data[idx+3] = a;
            }
            ctx.putImageData(imgData, 0, 0);
            
            mapSprite.texture = PIXI.Texture.from(canvas);
            mapSprite.scale.set(res * SCALE); 
            mapSprite.position.set(grid.info.origin.position.x * SCALE, -grid.info.origin.position.y * SCALE);
          });

          // Глобальный путь (A*) - Зеленая пунктирная или тонкая линия
          const globalPathSub = new ROSLIB.Topic({
            ros: rosService.ros,
            name: '/boat_global_path',
            messageType: 'nav_msgs/Path'
          });
          globalPathSub.subscribe((msg) => {
            drawPath(globalPathGraphic, msg, 0x10b981, 2, 0.6);
          });

          // Локальная траектория (TEB) - Ярко-синяя толстая линия
          const localPathSub = new ROSLIB.Topic({
            ros: rosService.ros,
            name: '/boat_local_path',
            messageType: 'nav_msgs/Path'
          });
          localPathSub.subscribe((msg) => {
            drawPath(localPathGraphic, msg, 0x3b82f6, 4, 0.8);
          });

          rosSubs.push(odomSub, trackSub, mapSub, globalPathSub, localPathSub, apfSub);
        }
      }, 500);
    }

    const handleResize = () => {
      app.renderer.resize(window.innerWidth, window.innerHeight);
      viewport.resize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      if (mockInterval) clearInterval(mockInterval);
      rosSubs.forEach(sub => sub.unsubscribe());
      if (appRef.current) appRef.current.destroy(true, { children: true, texture: true, baseTexture: true });
    };
  }, []);

  return (
    <div ref={canvasRef} style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', zIndex: 1 }} />
  );
};