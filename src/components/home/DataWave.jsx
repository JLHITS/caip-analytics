import { useEffect, useRef } from 'react';
import { CalendarDays, MessagesSquare, Phone, Users } from 'lucide-react';
import { drawWave } from './drawWave';

const signals = [
  { x: 0.19, title: 'Appointments', icon: <CalendarDays />, color: '#4ff7dd' },
  { x: 0.405, title: 'Telephony', icon: <Phone />, color: '#5bddff', below: true },
  { x: 0.686, title: 'Online consultations', icon: <MessagesSquare />, color: '#8caeff' },
  { x: 0.90, title: 'Workforce', icon: <Users />, color: '#c4a1ff', below: true },
];

export default function DataWave({ paused }) {
  const canvas = useRef(null);
  const field = useRef(null);
  const time = useRef(0);

  useEffect(() => {
    const surface = canvas.current;
    const stage = field.current;
    if (!window.CanvasRenderingContext2D) return;
    const ctx = surface.getContext('2d');
    if (!ctx) return;
    const markers = Array.from(stage.children);
    const pointer = { x: 0.5, y: 0.5, strength: 0 };
    let hover = false;
    let visible = true;
    let frame;
    let last = 0;
    let size;

    function render() {
      drawWave(ctx, size, time.current, pointer, signals, (index, y) => {
        markers[index].style.setProperty('--y', `${y}px`);
      });
    }

    function tick(now) {
      // Cap the workload on high-refresh displays. Keep phase on pause/resume.
      if (size && now - last >= 1000 / 45) {
        time.current += Math.min(0.05, (now - last) / 1000);
        last = now;
        pointer.strength += (Number(hover) - pointer.strength) * 0.08;
        render();
      }
      frame = requestAnimationFrame(tick);
    }

    function updatePlayback() {
      cancelAnimationFrame(frame);
      if (!paused && visible && !document.hidden) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    }

    function resize() {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const width = surface.clientWidth;
      const height = surface.clientHeight;
      if (!width || !height || !stage.clientWidth) return;
      surface.width = width * ratio;
      surface.height = height * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      size = {
        width, height, span: stage.clientWidth,
        left: stage.getBoundingClientRect().left - surface.getBoundingClientRect().left,
      };
      render();
    }

    function point(event) {
      if (event.pointerType === 'touch') return;
      const rect = stage.getBoundingClientRect();
      pointer.x = (event.clientX - rect.left) / rect.width;
      pointer.y = (event.clientY - rect.top) / rect.height;
      hover = true;
    }

    const leave = () => { hover = false; };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      updatePlayback();
    });
    const sizing = new ResizeObserver(resize);
    resize();
    sizing.observe(surface);
    sizing.observe(stage);
    observer.observe(surface);
    document.addEventListener('visibilitychange', updatePlayback);
    stage.addEventListener('pointermove', point);
    stage.addEventListener('pointerleave', leave);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      sizing.disconnect();
      document.removeEventListener('visibilitychange', updatePlayback);
      stage.removeEventListener('pointermove', point);
      stage.removeEventListener('pointerleave', leave);
    };
  }, [paused]);

  return (
    <div className="home-wave" role="img"
      aria-label="Illustration of four NHS datasets flowing together. Appointments, telephony, online consultations and workforce.">
      <canvas ref={canvas} aria-hidden="true" />
      <div className="home-wrap">
        <div ref={field} className="home-field" aria-hidden="true">
          {signals.map(({ x, title, icon, color, below }) => (
            <div className="home-marker" data-below={below} key={title}
              style={{ left: `${x * 100}%`, '--signal': color }}>
              <div>{icon}{title}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
