/*build:remove*/
/*eslint no-unused-vars: "error"*/
/*exported rest*/
const engine = {};
const performAbility = {}; const effectData = {}; const removeEffects = {};
/*build:end*/

const Rest = function(customEngine, customRemove, customPerform) {
    this.customEngine = customEngine;
    this.customRemove = customRemove;
    this.customPerform = customPerform;

    this.attributeList = [
        "hitPoints_max",
        "magicPoints_max",
        "resourceValue_max", "resourceReset"
    ];
    this.phaseAttributeList = [
        "resourceValue_max", "resourceReset"
    ];

    this.engine = function() {
        return this.customEngine ?? engine;
    };

    this.removeEffects = function() {
        return this.customRemove ?? removeEffects;
    };

    this.performAbility = function() {
        return this.customPerform ?? performAbility;
    };

    this.rest = function(type) {
        switch (type) {
            case "rest":
                this.longRest();
                break;
            case "phase":
                this.phase();
                break;
            case "end":
                this.end();
                break;
            default:
                this.engine().loge(`Unrecognized rest type ${type}`);
                break;
        }
    };

    this.longRest = function() {
        this.engine().logd("Initiating long rest");
        this.reset(this.attributeList, ["end", "permanent"], "rest");
    };

    this.phase = function() {
        this.engine().logd("Initiating phase reset");
        // Keep all effects except those that expire on phase change
        let expiries = Object.keys(effectData.expiries).filter(name => name !== "phase");
        this.reset(this.phaseAttributeList, expiries, "phase");
    };

    this.end = function() {
        this.engine().logd("Initiating end of adventure reset");
        this.reset(this.attributeList, ["permanent"], "end");
    };

    this.reset = function(attributes, exceptedEffectExpiries, resetType) {
        this.engine().getAttrsAndEffects(attributes, (values, effects) => {
            this.engine().logd("Removing effects");
            for (let effect of effects.effects) {
                if (effect.data.persistThroughRest || exceptedEffectExpiries.includes(effect.expiry)) {
                    continue;
                }
                this.removeEffects().remove(effect);
            }
            this.resetAttributes(attributes, values, resetType);
        });

        this.performAbility().resetAllUses();
    };

    this.resetAttributes = function(attributes, values, resetType) {
        this.engine().logd("Resetting HP/MP");
        var newAttributes = {};
        for (let attribute of attributes) {
            if (!attribute.includes("_max")) {
                continue;
            }
            let baseAttribute = attribute.replace("_max", "");
            if (baseAttribute === "resourceValue") {
                // Some jobs start encounters/phases with full job resource
                if (resetType === "phase" && values.resourceReset !== "full") {
                    continue;
                }
                newAttributes.resourceValue = values.resourceReset === "full" ? values.resourceValue_max : 0;
            } else {
                this.engine().logd("Setting " + baseAttribute + " to " + attribute + ": " + values[attribute]);
                newAttributes[baseAttribute] = values[attribute];
            }
        }

        if (resetType !== "phase") {
            newAttributes.barrierPoints = 0;
            // No jobs start with full secondary reset
            newAttributes.resource2Value = 0;
        }

        this.engine().set(newAttributes);
    };
};

const rest = new Rest();
this.export.Rest = Rest;
this.export.rest = rest;