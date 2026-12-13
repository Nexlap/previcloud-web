'use client'

import SaasControlCenter from '@/components/SaasControlCenter'
import { DashboardLayout } from '@/components/DashboardLayout'

export default function AdminPage() {
  return <DashboardLayout activeRoute="/admin" nomeAzienda="Amministrazione"><SaasControlCenter /></DashboardLayout>
}
