/*build:remove*/
/*eslint no-unused-vars: "error"*/
class AddEffects {}; class RemoveEffects {}; class PerformAbility {}; class Rest {}; class EffectState {}; const unpackNaN = {};
/*build:end*/

const EffectResolverState = function(job, level, hitPoints, hitPoints_max, barrierPoints, magicPoints, existingEffects, expiries) {
    this.job = job;
    this.level = level;
    this.hitPoints = hitPoints;
    this.hitPoints_max = hitPoints_max;
    this.barrierPoints = barrierPoints;
    this.magicPoints = magicPoints;
    this.existingEffects = existingEffects;
    this.expiries = expiries;

    this.effectState = function() {
        return new EffectState(
            this.job,
            this.level,
            this.hitPoints,
            this.hitPoints_max,
            this.barrierPoints,
            {},
            this.existingEffects
        );
    };
};

const EffectResolver = function(engine, removeEffects, rest, engineFactory) {
    this.engine = engine;
    this.removeEffects = removeEffects;
    this.rest = rest;
    this.engineFactory = engineFactory;

    this.resolve = function(expiries, shouldUpdateExpiries, completion) {
        let attributes = ["job", "level", "hitPoints", "hitPoints_max", "barrierPoints", "magicPoints"];
        this.engine.getAttrsAndEffects(attributes, (values, effects) => {
            let state = new EffectResolverState(
                values.job,
                values.level,
                values.hitPoints,
                values.hitPoints_max,
                values.barrierPoints,
                values.magicPoints,
                effects,
                expiries
            );
            var summaries = [];
            for (let effect of effects.effects) {
                let executeResult = this.executeIfApplicable(state, effect);
                if (executeResult.summary) {
                    summaries.push(executeResult.summary);
                }
                state = executeResult.state;
                summaries.push(this.refreshValueIfApplicable(effect));
                if (shouldUpdateExpiries) {
                    summaries.push(this.updateExpiryIfApplicable(effect));
                }
                summaries.push(this.removeIfApplicable(state, effect));
            }
            summaries = summaries.filter(summary => summary);
            completion(summaries.join(", "));
        });
    };

    this.executeIfApplicable = function(state, effect) {
        if (!this.isExecutable(effect, state.expiries)) {
            return { state: state, summary: null };
        }
        return this.executeEffect(state, effect);
    };
    
    this.removeIfApplicable = function(state, effect) {
        if (!state.expiries.includes(effect.expiry)) {
            return "";
        }
        this.engine.logd("Slating effect for removal: " + effect.adjustedName);
        var summary = `Expired <b>${effect.data.name}</b>`;
        if (effect.data.maskedType === "gem" && effect.adjustedName !== "carbuncle") {
            let addEffects = new AddEffects(this.engine, this.removeEffects, this.rest);
            summary += this.addBaseCarbuncleEffect(state.effectState(), addEffects);
        }
        this.removeEffects.remove(effect);
        summary += this.removeLinkedEffectIfNeeded(effect);
        return summary;
    };

    this.removeLinkedEffectIfNeeded = function(effect) {
        if (!effect.linkedId || !effect.linkedType || !effect.linkedEffectId || !effect.linkedName || !effect.linkedEffectName) {
            return "";
        }
        this.engine.logd("Removing linked effect on character/token");
        let targetCharacter;
        let targetToken;
        let name;
        if (effect.linkedType === "unique") {
            targetCharacter = getObj("character", effect.linkedId);
            name = targetCharacter.get("name");
            targetToken = null;
        } else {
            targetToken = getObj("graphic", effect.linkedId);
            name = targetToken.get("name");
            targetCharacter = getObj("character", targetToken.get("represents"));
        }
        if (!targetCharacter) {
            this.engine.logi("Couldn't find character for id " + effect.linkedId);
            return "";
        }

        let engine = this.engineFactory(effect.linkedType, targetToken, targetCharacter);
        let removeEffects = new RemoveEffects(engine);
        let performAbility = new PerformAbility(engine);
        let rest = new Rest(engine, removeEffects, performAbility);
        let addEffects = new AddEffects(engine, removeEffects, rest);
        engine.getEffect(effect.linkedEffectId, effect => {
            if (!effect) {
                return;
            }
            removeEffects.remove(effect);
            if (effect.data.maskedType === "gem") {
                this.addBaseCarbuncleEffect(null, addEffects);
            }
        });
        return `, expired linked effect <b>${effect.linkedEffectName}</b> on <b>${name}</b>`;
    };

    this.addBaseCarbuncleEffect = function(state, addEffects) {
        addEffects.addBySpecificationString(state, ["Carbuncle(1)"]);
        return `, activated <b>Carbuncle</b>`;
    };

    this.refreshValueIfApplicable = function(effect) {
        if (effect.expiry === "refresh" && effect.value == "0") {
            // Refresh the MP gain effect when Carbuncle is summoned
            var attributes = {};
            attributes[`${effect.fullId}_value`] = "1";
            this.engine.set(attributes);
            return "Carbuncle is able to recover your MP again";
        }
        return "";
    };

    this.updateExpiryIfApplicable = function(effect) {
        if (effect.expiry === "turn2") {
            var attributes = {};
            attributes[`${effect.fullId}_expiry`] = "turn";
            this.engine.set(attributes);
        }
        return "";
    };
    
    this.executeEffect = function(state, effect) {
        switch (this.searchValue(effect)) {
            case "aetherial_focus": {
                let magicPoints = Math.max(state.magicPoints_max + 1, 6);
                let newState = this.set(state, {
                    magicPoints: magicPoints
                });
                return { state: newState, summary: `Executed <b>Aetherial Focus</b>, giving 1 additional MP (6/5)` };
            }
            case "dot", "dot(x)": {
                var damage = unpackNaN(effect.value);
                if (damage < 1) {
                    this.engine.logi("Unable to perform dot(x); no value given");
                    return { state: state, summary: null };
                }
                var barrierDefinition = "";
                let attributes = {};
                if (state.barrierPoints > 0) {
                    var newBarrierValue = state.barrierPoints - damage;
                    damage = -newBarrierValue;

                    newBarrierValue = Math.max(newBarrierValue, 0);
                    attributes.barrierPoints = newBarrierValue;
                    barrierDefinition = `${state.barrierValue} to ${newBarrierValue} Barrier`;
                }

                var hitPointDefinition = "";
                if (damage > 0) {
                    let newValue = Math.max(state.hitPoints - damage, 0);
                    attributes.hitPoints = newValue;
                    hitPointDefinition = `${state.hitPoints} to ${newValue}/${state.hitPoints_max} HP`;
                }
                let newState = this.set(state, attributes);
                let changeSummary = [barrierDefinition, hitPointDefinition].filter(element => element).join(", ");
                return { state: newState, summary: `Executed <b>DOT (${effect.value})</b> (${changeSummary})` };
            }
            case "improved_padding": {
                if (state.barrierPoints < 1) {
                    let newState = this.set(state, {
                        barrierPoints: 1,
                        barrierPoints_max: 1
                    });
                    return { state: newState, summary: `Executed <b>Improved Padding</b> (1 Barrier)` };
                }
                return { state: state, summary: null };
            }
            case "lightweight_refit": {
                // Create effect to make the speed increase temporary
                let addEffects = new AddEffects(this.engine, this.removeEffects);
                let addState = state.effectState();
                addEffects.addBySpecificationString(addState, ["lightweight refit proc"]);

                return { state: state, summary: "Executed <b>Lightweight Refit</b>, +1 to speed until end of turn" };
            }
            case "precision_opener": {
                // Create advantage die effect until end of turn
                let id = this.engine.generateId();
                let attributes = {};
                attributes[`repeating_effects_${id}_icon`] = "https://raw.githubusercontent.com/p-dahlback/roll20-ffxiv-ttrpg/refs/heads/main/Images/Effects/advantage.png";
                attributes[`repeating_effects_${id}_type`] = "advantage";
                attributes[`repeating_effects_${id}_expiry`] = "turn";
                attributes[`repeating_effects_${id}_editable`] = "off";
                this.engine.set(attributes);

                return { state: state, summary: "Executed <b>Precision Opener</b>, +1 advantage die on one ability roll (valid until end of turn)" };
            }
            case "revivify", "revivify(x)": {
                var healing = unpackNaN(state.value);
                if (healing < 1) {
                    this.engine.logi("Unable to perform revivify(x); no value given");
                    return [];
                }
                let newValue = Math.min(state.hitPoints + healing, state.hitPoints_max);
                let newState = this.set(state, {
                    hitPoints: newValue
                });
                return { state: newState, summary: `Executed <b>Revivify (${state.value})</b> (${state.hitPoints} to ${newValue}/${state.hitPoints_max} HP)` };
            }
            default:
                this.engine.logi("Unrecognized effect " + JSON.stringify(effect.adjustedName));
                return { state: state, summary: null };
        }
    };

    this.set = function(state, attributes)  {
        this.engine.set(attributes);
        for (let attribute of Object.entries(attributes)) {
            if (attribute[0].startsWith("repeating")) {
                continue;
            }
            state[attribute[0]] = attribute[1]; 
        }
        return state;
    };

    this.isExecutable = function(effect, expiries) {
        switch (this.searchValue(effect)) {
            case "aetherial_focus":
                return expiries.includes("encounterstart");
            case "dot", "dot(x)":
                return expiries.includes("step");
            case "improved_padding":
                return expiries.includes("stepstart");
            case "lightweight_refit":
                return expiries.includes("encounterstart");
            case "precision_opener":
                return expiries.includes("encounterstart");
            case "revivify", "revivify(x)":
                return expiries.includes("step");
            default:
                return false;
        }
    };

    this.searchValue = function(effect) {
        switch (effect.data.maskedType) {
            case "augment":
            case "item":
                return effect.adjustedName;
            default:
                return effect.data.maskedType;
        }
    };
};

this.export.EffectResolverState = EffectResolverState;
this.export.EffectResolver = EffectResolver;