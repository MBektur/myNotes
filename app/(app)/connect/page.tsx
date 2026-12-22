import type { Metadata } from "next"
import { ConnectPage } from "@/components/notes/connect-page"

export const metadata: Metadata = { title: "myNotes · سۈنئىي ئەقىل" }

// AuthGate arqisida, peqet istemci tarapta: instant-navigation tekshürüshi kerek emes
export const instant = false

export default function Connect() {
  return <ConnectPage />
}
