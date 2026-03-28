/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useCallback, useRef, useEffect } from 'react';
import { 
  Pencil, 
  Eraser, 
  Undo2, 
  Redo2, 
  Layers, 
  Download, 
  Plus, 
  Trash2, 
  Eye, 
  EyeOff,
  Move,
  Minus,
  Plus as PlusIcon,
  RotateCcw,
  CircleDot,
  Sliders,
  X,
  LogIn,
  LogOut,
  Save,
  FolderOpen,
  Cloud,
  FilePlus,
  ChevronUp,
  ChevronDown
} from 'lucide-react';
import { Stage, Layer as KonvaLayer, Line as KonvaLine, Rect, Group } from 'react-konva';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from './lib/utils';
import { Tool, Layer, BlendingMode, BrushType, Drawing } from './types';
import { 
  auth, 
  db, 
  signInWithGoogle, 
  logout, 
  onSnapshot, 
  collection, 
  doc, 
  setDoc, 
  query, 
  where,
  Timestamp
} from './firebase';
import { onAuthStateChanged, User } from 'firebase/auth';

const INITIAL_LAYERS: Layer[] = [
  { id: 'layer-1', name: 'Layer 1', visible: true, opacity: 1, blendingMode: 'normal', lines: [] }
];

const BRUSH_PRESETS: { type: BrushType; name: string; hardness: number }[] = [
  { type: 'hard', name: 'Hard Round', hardness: 1 },
  { type: 'soft', name: 'Soft Round', hardness: 0.5 },
  { type: 'airbrush', name: 'Airbrush', hardness: 0.1 },
];

const BLENDING_MODES: BlendingMode[] = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten'];

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [tool, setTool] = useState<Tool>('brush');
  const [color, setColor] = useState('#ffffff');
  const [size, setSize] = useState(5);
  const [opacity, setOpacity] = useState(1);
  const [flow, setFlow] = useState(1);
  const [brushType, setBrushType] = useState<BrushType>('hard');
  
  const [layers, setLayers] = useState<Layer[]>(INITIAL_LAYERS);
  const [activeLayerId, setActiveLayerId] = useState('layer-1');
  const [activeLine, setActiveLine] = useState<any>(null);
  const [cursorPos, setCursorPos] = useState<{ x: number, y: number } | null>(null);
  
  const [history, setHistory] = useState<Layer[][]>([INITIAL_LAYERS]);
  const [historyStep, setHistoryStep] = useState(0);
  
  const [scale, setScale] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [dimensions, setDimensions] = useState({ width: window.innerWidth, height: window.innerHeight });
  
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
  const [showLayers, setShowLayers] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showQuickSize, setShowQuickSize] = useState(false);
  const [showDrawings, setShowDrawings] = useState(false);
  const [userDrawings, setUserDrawings] = useState<Drawing[]>([]);
  const [currentDrawingId, setCurrentDrawingId] = useState<string | null>(null);
  
  const isDrawing = useRef(false);
  const stageRef = useRef<any>(null);

  // Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      if (!u) {
        setUserDrawings([]);
        setCurrentDrawingId(null);
      }
    });
    return () => unsubscribe();
  }, []);

  // Fetch user drawings
  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, 'drawings'), where('userId', '==', user.uid));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const docs = snapshot.docs.map(doc => doc.data() as Drawing);
      setUserDrawings(docs.sort((a, b) => b.lastModified - a.lastModified));
    });
    return () => unsubscribe();
  }, [user]);

  const saveDrawing = async () => {
    if (!user) {
      alert("Please sign in to save your drawings.");
      return;
    }
    const id = currentDrawingId || `drawing-${Date.now()}`;
    const drawing: Drawing = {
      id,
      userId: user.uid,
      name: currentDrawingId ? userDrawings.find(d => d.id === id)?.name || 'Untitled' : `Drawing ${userDrawings.length + 1}`,
      layers,
      lastModified: Date.now()
    };
    try {
      await setDoc(doc(db, 'drawings', id), drawing);
      setCurrentDrawingId(id);
    } catch (error) {
      console.error("Error saving drawing:", error);
    }
  };

  const loadDrawing = (drawing: Drawing) => {
    setLayers(drawing.layers);
    setActiveLayerId(drawing.layers[0]?.id || 'layer-1');
    setCurrentDrawingId(drawing.id);
    setHistory([drawing.layers]);
    setHistoryStep(0);
    setShowDrawings(false);
  };

  const newDrawing = () => {
    if (confirm("Are you sure you want to start a new drawing? Unsaved changes will be lost.")) {
      setLayers(INITIAL_LAYERS);
      setActiveLayerId('layer-1');
      setCurrentDrawingId(null);
      setHistory([INITIAL_LAYERS]);
      setHistoryStep(0);
    }
  };

  const moveLayer = (id: string, direction: 'up' | 'down') => {
    const index = layers.findIndex(l => l.id === id);
    if (index === -1) return;
    if (direction === 'up' && index === 0) return;
    if (direction === 'down' && index === layers.length - 1) return;

    const newLayers = [...layers];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    [newLayers[index], newLayers[targetIndex]] = [newLayers[targetIndex], newLayers[index]];
    
    setLayers(newLayers);
    saveToHistory(newLayers);
  };

  // Handle window resize
  useEffect(() => {
    const handleResize = () => {
      setDimensions({
        width: window.innerWidth,
        height: window.innerHeight
      });
      setIsMobile(window.innerWidth < 768);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Undo/Redo logic
  const saveToHistory = useCallback((newLayers: Layer[]) => {
    const newHistory = history.slice(0, historyStep + 1);
    newHistory.push(JSON.parse(JSON.stringify(newLayers)));
    if (newHistory.length > 50) newHistory.shift();
    setHistory(newHistory);
    setHistoryStep(newHistory.length - 1);
  }, [history, historyStep]);

  const undo = useCallback(() => {
    if (historyStep > 0) {
      const prevStep = historyStep - 1;
      setHistoryStep(prevStep);
      setLayers(JSON.parse(JSON.stringify(history[prevStep])));
    }
  }, [history, historyStep]);

  const redo = useCallback(() => {
    if (historyStep < history.length - 1) {
      const nextStep = historyStep + 1;
      setHistoryStep(nextStep);
      setLayers(JSON.parse(JSON.stringify(history[nextStep])));
    }
  }, [history, historyStep]);

  const getRelativePointerPosition = (stage: any) => {
    const transform = stage.getAbsoluteTransform().copy();
    transform.invert();
    const pos = stage.getPointerPosition();
    return transform.point(pos);
  };

  // Drawing handlers
  const handleStart = (e: any) => {
    if (tool === 'move') return;
    
    isDrawing.current = true;
    const stage = e.target.getStage();
    const pos = getRelativePointerPosition(stage);
    setCursorPos(pos);
    
    setActiveLine({
      tool,
      points: [pos.x, pos.y],
      color: tool === 'eraser' ? '#ffffff' : color,
      size,
      opacity,
      flow,
      brushType
    });
  };

  const handleMove = (e: any) => {
    const stage = e.target.getStage();
    const pos = getRelativePointerPosition(stage);
    setCursorPos(pos);

    if (!isDrawing.current || tool === 'move' || !activeLine) return;
    
    setActiveLine((prev: any) => ({
      ...prev,
      points: prev.points.concat([pos.x, pos.y])
    }));
  };

  const handleEnd = () => {
    if (isDrawing.current && activeLine) {
      isDrawing.current = false;
      
      const newLayers = layers.map(layer => {
        if (layer.id === activeLayerId) {
          return {
            ...layer,
            lines: [...layer.lines, activeLine]
          };
        }
        return layer;
      });
      
      setLayers(newLayers);
      setActiveLine(null);
      saveToHistory(newLayers);
    }
  };

  // Layer management
  const addLayer = () => {
    const newId = `layer-${Date.now()}`;
    const newLayer: Layer = {
      id: newId,
      name: `Layer ${layers.length + 1}`,
      visible: true,
      opacity: 1,
      blendingMode: 'normal',
      lines: []
    };
    const newLayers = [newLayer, ...layers];
    setLayers(newLayers);
    setActiveLayerId(newId);
    saveToHistory(newLayers);
  };

  const deleteLayer = (id: string) => {
    if (layers.length <= 1) return;
    const newLayers = layers.filter(l => l.id !== id);
    setLayers(newLayers);
    if (activeLayerId === id) {
      setActiveLayerId(newLayers[0].id);
    }
    saveToHistory(newLayers);
  };

  const toggleVisibility = (id: string) => {
    const newLayers = layers.map(l => l.id === id ? { ...l, visible: !l.visible } : l);
    setLayers(newLayers);
    saveToHistory(newLayers);
  };

  const handleExport = () => {
    const uri = stageRef.current.toDataURL();
    const link = document.createElement('a');
    link.download = 'canvas-pro-export.png';
    link.href = uri;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleWheel = (e: any) => {
    e.evt.preventDefault();
    const scaleBy = 1.1;
    const stage = e.target.getStage();
    const oldScale = stage.scaleX();
    const pointer = stage.getPointerPosition();

    if (!pointer) return;

    const mousePointTo = {
      x: (pointer.x - stage.x()) / oldScale,
      y: (pointer.y - stage.y()) / oldScale,
    };

    const newScale = e.evt.deltaY < 0 ? oldScale * scaleBy : oldScale / scaleBy;
    
    setScale(newScale);
    setPosition({
      x: pointer.x - mousePointTo.x * newScale,
      y: pointer.y - mousePointTo.y * newScale,
    });
  };

  const canvasWidth = isMobile ? dimensions.width : dimensions.width - 320;
  const canvasHeight = isMobile ? dimensions.height - 120 : dimensions.height - 56;

  return (
    <div className="flex h-screen w-screen bg-bg overflow-hidden select-none font-sans flex-col md:flex-row">
      {/* Tools Sidebar (Desktop) / Bottom Bar (Mobile) */}
      <div className={cn(
        "bg-surface border-border z-20 flex",
        isMobile 
          ? "h-16 w-full border-t order-last items-center justify-around px-4" 
          : "w-16 h-full border-r flex-col items-center py-4 gap-4"
      )}>
        <ToolButton 
          active={tool === 'brush'} 
          onClick={() => setTool('brush')} 
          icon={<Pencil size={isMobile ? 24 : 20} />} 
          label="Brush"
        />
        <ToolButton 
          active={tool === 'eraser'} 
          onClick={() => setTool('eraser')} 
          icon={<Eraser size={isMobile ? 24 : 20} />} 
          label="Eraser"
        />
        <ToolButton 
          active={tool === 'move'} 
          onClick={() => setTool('move')} 
          icon={<Move size={isMobile ? 24 : 20} />} 
          label="Move"
        />

        <div className="relative">
          <ToolButton 
            active={showQuickSize} 
            onClick={() => setShowQuickSize(!showQuickSize)} 
            icon={<CircleDot size={isMobile ? 24 : 20} />} 
            label="Quick Size"
          />
          <AnimatePresence>
            {showQuickSize && (
              <motion.div
                initial={isMobile ? { y: 20, opacity: 0 } : { x: -20, opacity: 0 }}
                animate={isMobile ? { y: -80, opacity: 1 } : { x: 60, opacity: 1 }}
                exit={isMobile ? { y: 20, opacity: 0 } : { x: -20, opacity: 0 }}
                className={cn(
                  "absolute bg-surface border border-border p-4 rounded-2xl shadow-2xl z-50 flex flex-col gap-3 min-w-[200px]",
                  isMobile ? "bottom-full left-1/2 -translate-x-1/2 mb-4" : "top-0 left-0"
                )}
              >
                <div className="flex justify-between items-center">
                  <span className="text-[10px] uppercase font-mono text-text-secondary">Brush Size</span>
                  <span className="text-[10px] font-mono text-accent font-bold">{size}px</span>
                </div>
                <input 
                  type="range" 
                  min="1" 
                  max="100" 
                  value={size} 
                  onChange={(e) => setSize(parseInt(e.target.value))}
                  className="w-full accent-accent h-1.5 bg-border rounded-lg appearance-none cursor-pointer"
                />
                <div className="flex justify-between mt-1">
                  {[5, 15, 30, 60, 100].map(s => (
                    <button 
                      key={s}
                      onClick={() => { setSize(s); setShowQuickSize(false); }}
                      className={cn(
                        "w-6 h-6 rounded-full border border-border flex items-center justify-center hover:border-accent transition-colors",
                        size === s && "bg-accent border-accent"
                      )}
                    >
                      <div className="bg-text-primary rounded-full" style={{ width: Math.max(2, s/4), height: Math.max(2, s/4) }} />
                    </button>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        
        {!isMobile && (
          <div className="mt-auto flex flex-col gap-4">
            <ToolButton onClick={undo} icon={<Undo2 size={20} />} label="Undo" disabled={historyStep === 0} />
            <ToolButton onClick={redo} icon={<Redo2 size={20} />} label="Redo" disabled={historyStep === history.length - 1} />
          </div>
        )}

        {isMobile && (
          <>
            <ToolButton onClick={() => setShowLayers(true)} icon={<Layers size={24} />} label="Layers" />
            <ToolButton onClick={() => setShowSettings(true)} icon={<Sliders size={24} />} label="Settings" />
          </>
        )}
      </div>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col relative overflow-hidden">
        {/* Top Bar - Settings (Desktop) / Header (Mobile) */}
        <div className={cn(
          "bg-surface border-b border-border flex items-center px-4 md:px-6 z-10",
          isMobile ? "h-14 justify-between" : "h-14 gap-8"
        )}>
          {isMobile ? (
            <>
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full border-2 border-border" style={{ backgroundColor: color }} />
                <span className="text-xs font-bold uppercase tracking-widest">Canvas Pro</span>
              </div>
              <div className="flex items-center gap-1">
                <ToolButton onClick={undo} icon={<Undo2 size={18} />} label="Undo" disabled={historyStep === 0} />
                <ToolButton onClick={redo} icon={<Redo2 size={18} />} label="Redo" disabled={historyStep === history.length - 1} />
                <button onClick={newDrawing} className="p-2 text-accent"><FilePlus size={20} /></button>
                {user ? (
                  <button onClick={saveDrawing} className="p-2 text-accent"><Save size={20} /></button>
                ) : (
                  <button onClick={signInWithGoogle} className="p-2 text-accent"><LogIn size={20} /></button>
                )}
                <button onClick={handleExport} className="p-2 text-accent"><Download size={20} /></button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <span className="text-[10px] uppercase font-mono text-text-secondary tracking-wider">Color</span>
                <input 
                  type="color" 
                  value={color} 
                  onChange={(e) => setColor(e.target.value)}
                  className="w-8 h-8 rounded-full border-2 border-border cursor-pointer bg-transparent overflow-hidden"
                />
              </div>
              
              <div className="flex items-center gap-4 flex-1 max-w-xs">
                <span className="text-[10px] uppercase font-mono text-text-secondary tracking-wider">Size</span>
                <input 
                  type="range" 
                  min="1" 
                  max="100" 
                  value={size} 
                  onChange={(e) => setSize(parseInt(e.target.value))}
                  className="flex-1 accent-accent h-1 bg-border rounded-lg appearance-none cursor-pointer"
                />
                <span className="text-[10px] font-mono text-text-secondary w-6">{size}px</span>
              </div>

              <div className="flex items-center gap-4 flex-1 max-w-xs">
                <span className="text-[10px] uppercase font-mono text-text-secondary tracking-wider">Opacity</span>
                <input 
                  type="range" 
                  min="0" 
                  max="1" 
                  step="0.01"
                  value={opacity} 
                  onChange={(e) => setOpacity(parseFloat(e.target.value))}
                  className="flex-1 accent-accent h-1 bg-border rounded-lg appearance-none cursor-pointer"
                />
                <span className="text-[10px] font-mono text-text-secondary w-8">{Math.round(opacity * 100)}%</span>
              </div>

              <div className="ml-auto flex items-center gap-2">
                <button 
                  onClick={newDrawing}
                  className="flex items-center gap-2 px-3 py-1.5 bg-surface border border-border rounded-lg text-[10px] font-bold uppercase tracking-wider hover:bg-surface-hover transition-all"
                >
                  <FilePlus size={14} />
                  <span>New</span>
                </button>
                <button 
                  onClick={() => setShowDrawings(true)}
                  className="flex items-center gap-2 px-3 py-1.5 bg-surface border border-border rounded-lg text-[10px] font-bold uppercase tracking-wider hover:bg-surface-hover transition-all"
                >
                  <FolderOpen size={14} />
                  <span>Open</span>
                </button>
                {user ? (
                  <div className="flex items-center gap-2">
                    <button 
                      onClick={saveDrawing}
                      className="flex items-center gap-2 px-3 py-1.5 bg-accent text-bg rounded-lg text-[10px] font-bold uppercase tracking-wider hover:opacity-90 transition-all shadow-lg shadow-accent/20"
                    >
                      <Save size={14} />
                      <span>Save</span>
                    </button>
                    <div className="flex items-center gap-3 ml-2 pl-2 border-l border-border">
                      <img src={user.photoURL || ''} alt="" className="w-8 h-8 rounded-full border border-border" />
                      <button onClick={logout} className="p-2 text-text-secondary hover:text-red-400"><LogOut size={18} /></button>
                    </div>
                  </div>
                ) : (
                  <button 
                    onClick={signInWithGoogle}
                    className="flex items-center gap-2 px-3 py-1.5 bg-surface border border-border rounded-lg text-[10px] font-bold uppercase tracking-wider hover:bg-surface-hover transition-all"
                  >
                    <LogIn size={14} />
                    <span>Sign In</span>
                  </button>
                )}
                <button 
                  onClick={handleExport}
                  className="flex items-center gap-2 px-3 py-1.5 bg-surface border border-border rounded-lg text-[10px] font-bold uppercase tracking-wider hover:bg-surface-hover transition-all"
                >
                  <Download size={14} />
                  <span>Export</span>
                </button>
                <button 
                  onClick={() => { setScale(1); setPosition({ x: 0, y: 0 }); }}
                  className="p-2 hover:bg-surface-hover rounded-md text-text-secondary"
                  title="Reset View"
                >
                  <RotateCcw size={18} />
                </button>
              </div>
            </>
          )}
        </div>

        {/* Canvas Area */}
        <div className="flex-1 bg-[#1a1a1a] relative overflow-hidden touch-none">
          <div className="absolute inset-0 flex items-center justify-center">
            <Stage
              width={canvasWidth}
              height={canvasHeight}
              onMouseDown={handleStart}
              onMouseMove={handleMove}
              onMouseUp={handleEnd}
              onMouseLeave={() => setCursorPos(null)}
              onTouchStart={handleStart}
              onTouchMove={handleMove}
              onTouchEnd={handleEnd}
              onWheel={handleWheel}
              scaleX={scale}
              scaleY={scale}
              x={position.x}
              y={position.y}
              ref={stageRef}
              draggable={tool === 'move'}
            >
              <KonvaLayer>
                <Rect 
                  width={2000} 
                  height={2000} 
                  fill="#ffffff" 
                  x={-1000} 
                  y={-1000} 
                  shadowColor="black"
                  shadowBlur={20}
                  shadowOpacity={0.3}
                />
              </KonvaLayer>
              
              {[...layers].reverse().map((layer) => (
                layer.visible && (
                  <KonvaLayer key={layer.id} opacity={layer.opacity}>
                    <Group globalCompositeOperation={layer.blendingMode === 'normal' ? 'source-over' as any : layer.blendingMode as any}>
                      {layer.lines.map((line, i) => (
                        <KonvaLine
                          key={i}
                          points={line.points}
                          stroke={line.color}
                          strokeWidth={line.size}
                          tension={0.5}
                          lineCap="round"
                          lineJoin="round"
                          globalCompositeOperation={
                            line.tool === 'eraser' ? 'destination-out' : 'source-over'
                          }
                          opacity={line.opacity * (line.flow || 1)}
                          shadowBlur={line.brushType === 'soft' ? line.size * 0.5 : line.brushType === 'airbrush' ? line.size : 0}
                          shadowColor={line.color}
                          listening={false}
                        />
                      ))}
                      {activeLayerId === layer.id && activeLine && (
                        <KonvaLine
                          points={activeLine.points}
                          stroke={activeLine.color}
                          strokeWidth={activeLine.size}
                          tension={0.5}
                          lineCap="round"
                          lineJoin="round"
                          globalCompositeOperation={
                            activeLine.tool === 'eraser' ? 'destination-out' : 'source-over'
                          }
                          opacity={activeLine.opacity * (activeLine.flow || 1)}
                          shadowBlur={activeLine.brushType === 'soft' ? activeLine.size * 0.5 : activeLine.brushType === 'airbrush' ? activeLine.size : 0}
                          shadowColor={activeLine.color}
                          listening={false}
                        />
                      )}
                    </Group>
                  </KonvaLayer>
                )
              ))}

              {/* Brush Cursor */}
              {(tool === 'brush' || tool === 'eraser') && cursorPos && (
                <KonvaLayer listening={false}>
                  <KonvaLine
                    points={[
                      cursorPos.x - 5, cursorPos.y,
                      cursorPos.x + 5, cursorPos.y,
                      cursorPos.x, cursorPos.y,
                      cursorPos.x, cursorPos.y - 5,
                      cursorPos.x, cursorPos.y + 5
                    ]}
                    stroke={tool === 'eraser' ? '#ff4444' : '#000000'}
                    strokeWidth={1}
                    opacity={0.5}
                  />
                  <Rect
                    x={cursorPos.x - size / 2}
                    y={cursorPos.y - size / 2}
                    width={size}
                    height={size}
                    cornerRadius={size / 2}
                    stroke={tool === 'eraser' ? '#ff4444' : '#000000'}
                    strokeWidth={1}
                    dash={[4, 4]}
                    opacity={0.8}
                  />
                </KonvaLayer>
              )}
            </Stage>
          </div>
          
          {/* Zoom Indicator */}
          <div className="absolute bottom-4 left-4 md:bottom-6 md:left-6 bg-surface/80 backdrop-blur-md border border-border px-3 py-1.5 rounded-full flex items-center gap-3 text-[10px] font-mono text-text-secondary">
            <button onClick={() => setScale(s => s / 1.1)} className="p-1"><Minus size={12} /></button>
            <span>{Math.round(scale * 100)}%</span>
            <button onClick={() => setScale(s => s * 1.1)} className="p-1"><PlusIcon size={12} /></button>
          </div>
        </div>
      </div>

      {/* Layers Panel (Desktop Sidebar / Mobile Overlay) */}
      <AnimatePresence>
        {(!isMobile || showLayers) && (
          <motion.div 
            initial={isMobile ? { y: '100%' } : { x: '100%' }}
            animate={isMobile ? { y: 0 } : { x: 0 }}
            exit={isMobile ? { y: '100%' } : { x: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className={cn(
              "bg-surface border-border z-30 flex flex-col",
              isMobile 
                ? "fixed inset-x-0 bottom-0 h-[70vh] rounded-t-3xl border-t shadow-2xl" 
                : "w-64 border-l h-full"
            )}
          >
            <div className="h-14 border-b border-border flex items-center px-4 justify-between">
              <div className="flex items-center gap-2">
                <Layers size={16} className="text-accent" />
                <span className="text-xs font-bold uppercase tracking-widest">Layers</span>
              </div>
              <div className="flex items-center gap-2">
                <button 
                  onClick={addLayer}
                  className="p-2 hover:bg-surface-hover rounded-md text-accent transition-colors"
                >
                  <Plus size={20} />
                </button>
                {isMobile && (
                  <button onClick={() => setShowLayers(false)} className="p-2 text-text-secondary">
                    <X size={20} />
                  </button>
                )}
              </div>
            </div>
            
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
              <AnimatePresence initial={false}>
                {layers.map((layer) => (
                  <motion.div
                    key={layer.id}
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    onClick={() => setActiveLayerId(layer.id)}
                    className={cn(
                      "group flex items-center gap-3 p-4 rounded-xl border transition-all cursor-pointer",
                      activeLayerId === layer.id 
                        ? "bg-surface-hover border-accent/50 shadow-lg shadow-accent/5" 
                        : "bg-transparent border-transparent hover:border-border"
                    )}
                  >
                    <button 
                      onClick={(e) => { e.stopPropagation(); toggleVisibility(layer.id); }}
                      className={cn(
                        "p-2 rounded-lg hover:bg-bg transition-colors",
                        layer.visible ? "text-text-primary" : "text-text-secondary opacity-50"
                      )}
                    >
                      {layer.visible ? <Eye size={18} /> : <EyeOff size={18} />}
                    </button>
                    
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-bold truncate">{layer.name}</div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] text-text-secondary font-mono uppercase">
                          {layer.lines.length} strokes
                        </span>
                        <select 
                          value={layer.blendingMode}
                          onChange={(e) => {
                            const newLayers = layers.map(l => l.id === layer.id ? { ...l, blendingMode: e.target.value as BlendingMode } : l);
                            setLayers(newLayers);
                            saveToHistory(newLayers);
                          }}
                          className="text-[8px] bg-bg border border-border rounded px-1 uppercase font-mono text-text-secondary"
                        >
                          {BLENDING_MODES.map(m => <option key={m} value={m}>{m}</option>)}
                        </select>
                      </div>
                    </div>

                    <div className={cn(
                      "flex items-center gap-1 transition-all",
                      isMobile ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                    )}>
                      <button 
                        onClick={(e) => { 
                          e.stopPropagation(); 
                          const newLayers = layers.map(l => l.id === layer.id ? { ...l, lines: [] } : l);
                          setLayers(newLayers);
                          saveToHistory(newLayers);
                        }}
                        className="p-2 rounded-lg text-text-secondary hover:text-accent"
                      >
                        <RotateCcw size={16} />
                      </button>
                      <button 
                        onClick={(e) => { e.stopPropagation(); deleteLayer(layer.id); }}
                        className="p-2 rounded-lg text-text-secondary hover:text-red-400"
                        disabled={layers.length <= 1}
                      >
                        <Trash2 size={16} />
                      </button>
                      <div className="flex flex-col gap-0.5">
                        <button 
                          onClick={(e) => { e.stopPropagation(); moveLayer(layer.id, 'up'); }}
                          disabled={layers.indexOf(layer) === 0}
                          className="p-1 rounded hover:bg-bg text-text-secondary disabled:opacity-20"
                        >
                          <ChevronUp size={12} />
                        </button>
                        <button 
                          onClick={(e) => { e.stopPropagation(); moveLayer(layer.id, 'down'); }}
                          disabled={layers.indexOf(layer) === layers.length - 1}
                          className="p-1 rounded hover:bg-bg text-text-secondary disabled:opacity-20"
                        >
                          <ChevronDown size={12} />
                        </button>
                      </div>
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>

            <div className="p-6 border-t border-border bg-bg/50">
              <div className="flex items-center justify-between mb-3">
                <span className="text-[10px] uppercase font-mono text-text-secondary">Layer Opacity</span>
                <span className="text-[10px] font-mono text-text-secondary">
                  {Math.round((layers.find(l => l.id === activeLayerId)?.opacity || 1) * 100)}%
                </span>
              </div>
              <input 
                type="range" 
                min="0" 
                max="1" 
                step="0.01"
                value={layers.find(l => l.id === activeLayerId)?.opacity || 1} 
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  setLayers(layers.map(l => l.id === activeLayerId ? { ...l, opacity: val } : l));
                }}
                className="w-full accent-accent h-2 bg-border rounded-lg appearance-none cursor-pointer"
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile Settings Overlay */}
      <AnimatePresence>
        {isMobile && showSettings && (
          <motion.div 
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            className="fixed inset-x-0 bottom-0 h-[50vh] bg-surface z-40 rounded-t-3xl border-t border-border p-8 flex flex-col gap-8 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-widest">Brush Settings</span>
              <button onClick={() => setShowSettings(false)} className="p-2 text-text-secondary">
                <X size={20} />
              </button>
            </div>

            <div className="flex flex-col gap-6">
              <div className="flex items-center gap-6">
                <span className="text-[10px] uppercase font-mono text-text-secondary w-12">Brush</span>
                <div className="flex-1 flex gap-2 overflow-x-auto py-2">
                  {BRUSH_PRESETS.map(p => (
                    <button 
                      key={p.type}
                      onClick={() => setBrushType(p.type)}
                      className={cn(
                        "px-3 py-1.5 rounded-lg border text-[10px] uppercase font-mono transition-all whitespace-nowrap",
                        brushType === p.type ? "bg-accent text-bg border-accent" : "bg-bg border-border text-text-secondary"
                      )}
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-6">
                <span className="text-[10px] uppercase font-mono text-text-secondary w-12">Color</span>
                <div className="flex-1 flex gap-3 overflow-x-auto py-2">
                  {['#ffffff', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff', '#000000'].map(c => (
                    <button 
                      key={c}
                      onClick={() => setColor(c)}
                      className={cn(
                        "w-10 h-10 rounded-full border-2 shrink-0 transition-transform",
                        color === c ? "border-accent scale-110" : "border-border"
                      )}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                  <input 
                    type="color" 
                    value={color} 
                    onChange={(e) => setColor(e.target.value)}
                    className="w-10 h-10 rounded-full border-2 border-border cursor-pointer bg-transparent overflow-hidden shrink-0"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-3">
                <div className="flex justify-between">
                  <span className="text-[10px] uppercase font-mono text-text-secondary">Size</span>
                  <span className="text-[10px] font-mono text-text-secondary">{size}px</span>
                </div>
                <input 
                  type="range" 
                  min="1" 
                  max="100" 
                  value={size} 
                  onChange={(e) => setSize(parseInt(e.target.value))}
                  className="w-full accent-accent h-2 bg-border rounded-lg appearance-none cursor-pointer"
                />
              </div>

              <div className="flex flex-col gap-3">
                <div className="flex justify-between">
                  <span className="text-[10px] uppercase font-mono text-text-secondary">Opacity</span>
                  <span className="text-[10px] font-mono text-text-secondary">{Math.round(opacity * 100)}%</span>
                </div>
                <input 
                  type="range" 
                  min="0" 
                  max="1" 
                  step="0.01"
                  value={opacity} 
                  onChange={(e) => setOpacity(parseFloat(e.target.value))}
                  className="w-full accent-accent h-2 bg-border rounded-lg appearance-none cursor-pointer"
                />
              </div>

              <div className="flex flex-col gap-3">
                <div className="flex justify-between">
                  <span className="text-[10px] uppercase font-mono text-text-secondary">Flow</span>
                  <span className="text-[10px] font-mono text-text-secondary">{Math.round(flow * 100)}%</span>
                </div>
                <input 
                  type="range" 
                  min="0" 
                  max="1" 
                  step="0.01"
                  value={flow} 
                  onChange={(e) => setFlow(parseFloat(e.target.value))}
                  className="w-full accent-accent h-2 bg-border rounded-lg appearance-none cursor-pointer"
                />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Drawings Overlay */}
      <AnimatePresence>
        {showDrawings && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-bg/80 backdrop-blur-md z-50 flex items-center justify-center p-4"
          >
            <div className="bg-surface border border-border w-full max-w-2xl rounded-3xl shadow-2xl flex flex-col max-h-[80vh]">
              <div className="p-6 border-b border-border flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Cloud size={20} className="text-accent" />
                  <span className="text-sm font-bold uppercase tracking-widest">My Cloud Drawings</span>
                </div>
                <button onClick={() => setShowDrawings(false)} className="p-2 text-text-secondary hover:bg-surface-hover rounded-full">
                  <X size={20} />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
                {userDrawings.length === 0 ? (
                  <div className="col-span-full py-12 text-center text-text-secondary font-mono text-xs">
                    No drawings found in the cloud.
                  </div>
                ) : (
                  userDrawings.map(d => (
                    <div 
                      key={d.id}
                      onClick={() => loadDrawing(d)}
                      className="group p-4 bg-bg border border-border rounded-2xl hover:border-accent transition-all cursor-pointer"
                    >
                      <div className="text-xs font-bold mb-1">{d.name}</div>
                      <div className="text-[10px] text-text-secondary font-mono">
                        {new Date(d.lastModified).toLocaleDateString()} • {d.layers.length} layers
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ToolButton({ 
  active, 
  onClick, 
  icon, 
  label, 
  disabled 
}: { 
  active?: boolean; 
  onClick: () => void; 
  icon: React.ReactNode; 
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "relative p-3 rounded-xl transition-all group flex items-center justify-center",
        active 
          ? "bg-accent text-bg shadow-lg shadow-accent/20" 
          : "text-text-secondary hover:bg-surface-hover hover:text-text-primary",
        disabled && "opacity-30 cursor-not-allowed"
      )}
      title={label}
    >
      {icon}
      <span className="hidden md:block absolute left-full ml-4 px-2 py-1 bg-surface border border-border text-[10px] rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50">
        {label}
      </span>
    </button>
  );
}

