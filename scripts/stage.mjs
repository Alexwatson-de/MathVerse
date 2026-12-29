import { rmSync, cpSync } from 'node:fs'
rmSync('desktop/dist', { recursive: true, force: true })
cpSync('dist', 'desktop/dist', { recursive: true })
