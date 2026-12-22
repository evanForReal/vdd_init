import { Home } from "./Home";
import { WorkoutApp } from "./WorkoutApp";
import { NutritionApp } from "./nutrition/NutritionApp";
import { TdApp } from "./td/TdApp";
import { BetterDApp } from "./betterd/BetterDApp";
import { JournalApp } from "./journal/JournalApp";
import { AudiobookApp } from "./audiobook/AudiobookApp";
import { go, useRoute } from "./desktop/env";
import { BookmarksProvider } from "./context/BookmarksContext";

export default function App() {
  const mode = useRoute().split("/")[0];

  return (
    <BookmarksProvider>
      {mode === "workout" ? (
        <WorkoutApp onBack={() => go("")} />
      ) : mode === "nutrition" ? (
        <NutritionApp onBack={() => go("")} />
      ) : mode === "td" ? (
        <TdApp onBack={() => go("")} />
      ) : mode === "betterd" ? (
        <BetterDApp onBack={() => go("")} />
      ) : mode === "journal" ? (
        <JournalApp onBack={() => go("")} />
      ) : mode === "audiobook" ? (
        <AudiobookApp onBack={() => go("")} />
      ) : (
        <Home
          onEnterWorkout={() => go("workout")}
          onEnterNutrition={() => go("nutrition")}
          onEnterTd={() => go("td")}
          onEnterBetterD={() => go("betterd")}
          onEnterBlog={() => go("journal")}
          onEnterAudiobook={() => go("audiobook")}
        />
      )}
    </BookmarksProvider>
  );
}
