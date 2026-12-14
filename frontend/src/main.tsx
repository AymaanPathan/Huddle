import { MotionConfig } from 'motion/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/anek-latin/standard.css';
import '@fontsource-variable/anek-devanagari/wght.css';
import '@xyflow/react/dist/base.css';
import './styles/base.css';
import './styles/shell.css';
import './styles/parent.css';
import './styles/workflows.css';
import './styles/circle.css';
import { App } from './App';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <MotionConfig reducedMotion="user" transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}>
        <App />
      </MotionConfig>
    </StrictMode>,
  );
}
