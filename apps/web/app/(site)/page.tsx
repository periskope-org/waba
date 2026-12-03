import { Faq } from "@/components/site/home/faq";
import { Features } from "@/components/site/home/features";
import { Hero } from "@/components/site/home/hero";
import { Pricing } from "@/components/site/home/pricing";

export default function Home() {
  return (
    <div id="top">
      <Hero />
      <Features />
      <Pricing />
      <Faq />
    </div>
  );
}
