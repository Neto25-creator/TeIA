import { useEffect, useState } from 'react'

export type DesktopControlSize = 'md' | 'lg'

export interface DesktopLayoutDensity {
  /** Tamanho nativo dos controles Liquid Glass: 40px ('md') em notebooks e 48px ('lg') em telas >= 1680px. */
  controlSize: DesktopControlSize
  /** Em larguras desktop intermediárias (< 1280px), compacta rótulos secundários para preservar o respiro da barra. */
  isCompactDesktop: boolean
}

export const DESKTOP_LG_BREAKPOINT = 1680
export const DESKTOP_COMPACT_BREAKPOINT = 1280

export function getDesktopLayoutDensity(width: number): DesktopLayoutDensity {
  return {
    controlSize: width >= DESKTOP_LG_BREAKPOINT ? 'lg' : 'md',
    isCompactDesktop: width < DESKTOP_COMPACT_BREAKPOINT,
  }
}

/**
 * Ajusta o tamanho nativo dos componentes Liquid Glass ('md' = 40px em notebooks,
 * 'lg' = 48px em monitores Full HD / 1920+) sem usar CSS zoom ou transform: scale,
 * preservando 100% do alinhamento WebGL2 das gotas e lentes de refração.
 */
export function useDesktopControlSize(): DesktopLayoutDensity {
  const [density, setDensity] = useState<DesktopLayoutDensity>(() =>
    getDesktopLayoutDensity(typeof window !== 'undefined' ? window.innerWidth : 1440),
  )

  useEffect(() => {
    const update = () => {
      const next = getDesktopLayoutDensity(window.innerWidth)
      setDensity((prev) =>
        prev.controlSize === next.controlSize && prev.isCompactDesktop === next.isCompactDesktop
          ? prev
          : next,
      )
    }

    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])

  return density
}
