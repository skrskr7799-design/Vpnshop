# Empty ticks are an operation-cost control. This does not change the production cadence.
for population in empty loaded; do
  if [[ $population == loaded ]]; then seed 1 10000 >"$out/load"; fi
  for panel in off on; do
    for monitor in off on; do
      for rep in 1 2 3; do
        "${lab[@]}" LAB_PANEL="$panel" LAB_MONITOR="$monitor" node --require tsx/cjs \
          <"$here/memory.cjs" >"$out/$population.$panel.$monitor.$rep.jsonl"
        if [[ $profile == quick ]]; then break; fi
      done
    done
  done
done
