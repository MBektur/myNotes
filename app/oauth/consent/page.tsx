import type { Metadata } from "next"
import { Suspense } from "react"
import { ConsentScreen } from "@/components/auth/consent-screen"
import { Splash } from "@/components/auth/splash"

export const metadata: Metadata = { title: "myNotes · OAuth", robots: { index: false }, referrer: "no-referrer" }

// AuthGate arqisida, peqet istemci tarapta (app/(app) sehipiliri bilen oxshash)
export const instant = false

export default function Consent() {
  return (
    <Suspense fallback={<Splash />}>
      <ConsentScreen />
    </Suspense>
  )
}
