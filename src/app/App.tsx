import { useEffect } from 'react';
import { Viewport } from '@/ui/viewport/Viewport';
import { useEditor } from './store';
import { PROJECT_TEMPLATES } from '@/project/Templates';

export function App() {
  useEffect(() => {
    const s = useEditor.getState();
    if (Object.keys(s.scene().objects).length === 0) s.loadProject(PROJECT_TEMPLATES[1].build());
    s.setUi({ dialog: null });
  }, []);
  return (
    <div className="h-full w-full">
      <Viewport onReady={(e) => e.autoExposeCameras()} />
    </div>
  );
}
