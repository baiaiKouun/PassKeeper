import type { PasskeeperApi } from '../../shared/api'
declare global {
  interface Window {
    passkeeper: PasskeeperApi
  }
}
