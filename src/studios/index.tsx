import { lazy, type ComponentType, Component, type ReactNode } from 'react'
import {
  Box,
  ChartNoAxesColumn,
  Orbit,
  Triangle,
  Axis3D,
  BookOpenText,
  FunctionSquare,
  Clapperboard,
  GraduationCap,
  ScissorsLineDashed,
  AudioLines,
  NotebookPen,
  Sparkles,
  Activity,
  Rotate3d,
  type LucideIcon,
} from 'lucide-react'
import type { StudioProps } from '../ui/types'
export type StudioInfo = { id: string; name: string; icon: LucideIcon; standalone?: boolean; sub?: boolean }
const modules = import.meta.glob<{ default: ComponentType<StudioProps & { mode: string }> }>([
  './*.tsx',
  '!./index.tsx',
  '!./lgUI.tsx',
])
const components = new Map<string, ComponentType<StudioProps & { mode: string }>>()
function studio(id: string, name: string, icon: LucideIcon, file: string, standalone = false, sub = false) {
  components.set(id, lazy(modules[`./${file}.tsx`]))
  return { id, name, icon, standalone, sub }
}
export const studios: StudioInfo[] = [
  studio('explorer', '3D Concept Explorer', Rotate3d, 'Explorer', true),
  studio('3d', '3D View', Box, 'Space', false, true),
  studio('calculus', 'Calculus Studio', FunctionSquare, 'Calculus'),
  studio('linear', 'Linear Algebra', Axis3D, 'Linear', true),
  studio('geometry', 'Geometry Studio', Triangle, 'Geometry', true),
  studio('statistics', 'Probability & Statistics', ChartNoAxesColumn, 'Statistics', true),
  studio('ode', 'Differential Equations', Activity, 'ODE', true),
  studio('physics', 'Physics Laboratory', Orbit, 'Physics', true),
  studio('orchestra', 'Formula Orchestra', AudioLines, 'Orchestra', true),
  studio('formulas', 'Formula Explorer', BookOpenText, 'Library', true),
  studio('surgery', 'Equation Surgery', ScissorsLineDashed, 'Transform'),
  studio('animation', 'Animation Studio', Clapperboard, 'Animation'),
  studio('notebook', 'Notebook', NotebookPen, 'Notebook'),
  studio('library', 'Learning Library', GraduationCap, 'Library', true),
  studio('tutor', 'AI Tutor', Sparkles, 'Tutor', true),
]
class Boundary extends Component<{ children: ReactNode; back: () => void }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <div className="labEmpty">
        <p>Unable to render this workspace. Check the project inputs or undo the last edit.</p>
        <button className="primary" onClick={this.props.back}>
          Return to Canvas
        </button>
      </div>
    ) : (
      this.props.children
    )
  }
}
export function Studio(props: StudioProps & { mode: string }) {
  const Panel = components.get(props.mode)
  return Panel ? (
    <Boundary key={props.mode + props.p.id} back={() => props.go('graph')}>
      <Panel {...props} />
    </Boundary>
  ) : null
}
