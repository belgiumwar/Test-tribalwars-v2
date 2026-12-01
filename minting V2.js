ScriptAPI.register('Devils Minting Resource Balancer', true, 'ixfuryanix (Devilicious#9733)', 'nl.tribalwars@coma.innogames.de');

const COIN_COST = { wood: 28000, stone: 30000, iron: 25000, total: 83000 };

String.prototype.toCoord = function (objectified) {
    const c = this.match(/\d{1,3}\|\d{1,3}/g)?.pop();
    if (!c) return null;
    if (objectified) {
        const [x, y] = c.split('|');
        return { x: x, y: y, full: c };
    }
    return c;
};
String.prototype.toNumber = function () {
    return Number(this.trim().replace(/\./g, ''));
};
const groupToBalance = game_data.group_id;

if (window.location.href.indexOf(`&screen=overview_villages&mode=prod&page=-1&group=${groupToBalance}`) < 0) {
    window.location.assign(`${game_data.link_base_pure}overview_villages&mode=prod&page=-1&group=${groupToBalance}`);
} else {
    if (typeof window.twLib === 'undefined') {
        window.twLib = {
            queues: null,
            init: function () {
                if (this.queues === null) {
                    this.queues = this.queueLib.createQueues(5);
                }
            },
            queueLib: {
                maxAttempts: 3,
                Item: function (action, arg, promise = null) {
                    this.action = action;
                    this.arguments = arg;
                    this.promise = promise;
                    this.attempts = 0;
                },
                Queue: function () {
                    this.list = [];
                    this.working = false;
                    this.length = 0;

                    this.doNext = function () {
                        let item = this.dequeue();
                        let self = this;

                        if (item.action === 'openWindow') {
                            window.open(...item.arguments).addEventListener('DOMContentLoaded', function () {
                                self.start();
                            });
                        } else {
                            $[item.action](...item.arguments).done(function () {
                                item.promise.resolve.apply(null, arguments);
                                self.start();
                            }).fail(function () {
                                item.attempts += 1;
                                if (item.attempts < twLib.queueLib.maxAttempts) {
                                    self.enqueue(item, true);
                                } else {
                                    item.promise.reject.apply(null, arguments);
                                }

                                self.start();
                            });
                        }
                    };

                    this.start = function () {
                        if (this.length) {
                            this.working = true;
                            this.doNext();
                        } else {
                            this.working = false;
                        }
                    };

                    this.dequeue = function () {
                        this.length -= 1;
                        return this.list.shift();
                    };

                    this.enqueue = function (item, front = false) {
                        (front) ? this.list.unshift(item) : this.list.push(item);
                        this.length += 1;

                        if (!this.working) {
                            this.start();
                        }
                    };
                },
                createQueues: function (amount) {
                    let arr = [];

                    for (let i = 0; i < amount; i++) {
                        arr[i] = new twLib.queueLib.Queue();
                    }

                    return arr;
                },
                addItem: function (item) {
                    let leastBusyQueue = twLib.queues.map(q => q.length).reduce((next, curr) => (curr < next) ? curr : next, 0);
                    twLib.queues[leastBusyQueue].enqueue(item);
                },
                orchestrator: function (type, arg) {
                    let promise = $.Deferred();
                    let item = new twLib.queueLib.Item(type, arg, promise);

                    twLib.queueLib.addItem(item);

                    return promise;
                }
            },
            ajax: function () {
                return twLib.queueLib.orchestrator('ajax', arguments);
            },
            get: function () {
                return twLib.queueLib.orchestrator('get', arguments);
            },
            post: function () {
                return twLib.queueLib.orchestrator('post', arguments);
            },
            openWindow: function () {
                let item = new twLib.queueLib.Item('openWindow', arguments);

                twLib.queueLib.addItem(item);
            }
        };

        twLib.init();
    }

    class Resource {
        constructor(wood, stone, iron) {
            return { 'wood': wood, 'stone': stone, 'iron': iron, 'total': wood + stone + iron };
        }
    }

    class IncomingResourceVillage {
        constructor(row) {
            this.coordinates = $(row).find('td:eq(4) a').text().toCoord(true);
            this.id = Number($(row).find('td:eq(4) a').attr('href').match(/id=(\d+)/).pop());
            this.resources = new Resource(this.getResource(row, '.wood'), this.getResource(row, '.stone'), this.getResource(row, '.iron'));
        }

        getResource(row, clazz) {
            return $(row).find(`${clazz}`).parent().text().toNumber() || $(row).find(`${clazz}`).text().toNumber();
        }
    }

    class TribalWarsVillage {
        targetVillage = undefined;
        resources = new Resource(0, 0, 0);
        resourcesToSend = new Resource(0, 0, 0);
        resourcesIncoming = new Resource(0, 0, 0);
        averageResourcesNextGroup = new Resource(0, 0, 0);

        constructor(row) {
            const coord = $(row).find('td:eq(1)').text().toCoord(true);
            if (!coord) return null;
            this.coordinates = coord;
            const href = $(row).find('td:eq(1) a').attr('href') || '';
            this.id = Number((href.match(/village=(\d+)/) || [0, 0]).pop());
            this.name = $(row).find('td:eq(1) a span').text().trim() || $(row).find('td:eq(1)').text().trim();
            const [availableMerchants, totalMerchants] = $(row).find('td:eq(5)').text().split('/');
            this.tradingCapacity = Number(availableMerchants) * 1000 || 0;
            this.merchants = Number(totalMerchants) || 0;
            this.maxStorage = Number($(row).find('td:eq(4)').text().toNumber()) || 0;
            this.resources = new Resource($(row).find('.wood').text().toNumber(), $(row).find('.stone').text().toNumber(), $(row).find('.iron').text().toNumber());
        }

        setTargetVillage(targetVillage) {
            this.targetVillage = targetVillage;
            this.resourcesToSend = new Resource(calculateResource(this, 'wood'), calculateResource(this, 'stone'), calculateResource(this, 'iron'));
        }

        setCoinTargetVillage(targetVillage) {
            this.targetVillage = targetVillage;
            this.resourcesToSend = calculateCoinResources(this);
        }

        setAverageResourcesTargetGroup(averageResourcesNextGroup, villages, shouldBalanceAllResourcesToAveragePerGroup) {
            if (shouldBalanceAllResourcesToAveragePerGroup && settings.balanceResourcesToAveragePerNextGroup) {
                this.averageResourcesNextGroup = new Resource(
                    Number((averageResourcesNextGroup.wood / villages).toFixed(0)),
                    Number((averageResourcesNextGroup.stone / villages).toFixed(0)),
                    Number((averageResourcesNextGroup.iron / villages).toFixed(0))
                );
            } else {
                this.averageResourcesNextGroup = new Resource(
                    settings.margin * this.targetVillage.maxStorage,
                    settings.margin * this.targetVillage.maxStorage,
                    settings.margin * this.targetVillage.maxStorage
                );
            }
        }

        get distanceToTarget() {
            return this.targetVillage ? distance(this.coordinates, this.targetVillage.coordinates).toFixed(3) : -1;
        }

        calculateTargetNewTotalResource(resource, initialResource) {
            return this.targetVillage ? initialResource + this.targetVillage.resources[resource]
                + (this.targetVillage.resourcesIncoming[resource]) : 0;
        }

        movements(resource) {
            return `<span style="color: red">-${Format.number(this.resourcesToSend[resource])}</span> <span style="color: green">+ ${Format.number(this.resourcesIncoming[resource])}</span>`;
        }
    }

    let settings = {
        version: 'v1.1',
        margin: 0.8,
        minimumResourceToSend: 5000,
        maximumDistanceMerchant: 10,
        groupDivider: 10.0,
        ratio: new Resource(33.5, 36.1, 30.1),
        balancingMethod: 'default',
        debugEnabled: false,
        mintingVillages: {},
        balanceResourcesToAveragePerNextGroup: false
    };

    const groupBy = (array, keyFunc) => {
        let r = {};
        array.forEach((x) => {
            let y = keyFunc(x);
            r[y] = (r[y] || []).concat(x);
        });
        return Object.keys(r).map((y) => r[y]);
    };
    const distance = (origin, target) => Math.sqrt(Math.pow(origin.x - target.x, 2) + Math.pow(origin.y - target.y, 2));
    const sortByTradingCapacity = (a, b) => a.tradingCapacity * a.resources.total < b.tradingCapacity * b.resources.total ? 1 : -1;
    const sortByTotalResources = (a, b) => ((3 * a.maxStorage) - (a.resources.total + a.resourcesIncoming.total)) > ((3 * b.maxStorage) - (b.resources.total + b.resourcesIncoming.total)) ? 1 : -1;

    const calculateResource = (village, resource) => {
        let resourceToSend = parseInt((village.tradingCapacity) * (settings.ratio[resource] / 100));
        if (settings.balancingMethod === 'default') {
            resourceToSend = parseInt(village.resources[resource] / village.resources.total * village.tradingCapacity);
        }
        resourceToSend = resourceToSend > village.resources[resource] ? village.resources[resource] : resourceToSend;
        return resourceToSend < settings.minimumResourceToSend ? 0 : resourceToSend;
    };

    const calculateCoinResources = (village) => {
        const coinsByMerchants = village.tradingCapacity / COIN_COST.total;
        const coinsByResources = Math.min(
            village.resources.wood / COIN_COST.wood,
            village.resources.stone / COIN_COST.stone,
            village.resources.iron / COIN_COST.iron
        );
        const coinUnits = Math.max(0, Math.min(coinsByMerchants, coinsByResources));

        const wood = Math.floor(coinUnits * COIN_COST.wood);
        const stone = Math.floor(coinUnits * COIN_COST.stone);
        const iron = Math.floor(coinUnits * COIN_COST.iron);

        if ((wood + stone + iron) < settings.minimumResourceToSend) {
            return new Resource(0, 0, 0);
        }
        return new Resource(wood, stone, iron);
    };

    const formatTimes = (d, bold = false) => {
        const pad = (num, size) => ('000' + num).slice(size * -1);

        let formattedTime = d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + (d.getDate())).slice(-2) + " " + ("0" + (d.getHours())).slice(-2) + ":" + ("0" + (d.getMinutes())).slice(-2) + ":" + ("0" + (d.getSeconds())).slice(-2) + "." + pad(d.getMilliseconds(), 3);
        return bold ? formattedTime.replace(/\d+:\d+:\d+.\d+/, '[b]$&[/b]') : formattedTime;
    };

    const enoughResources = (resources) => resources.wood > 0 || resources.stone > 0 || resources.iron > 0;
    const getIncomingResources = () => twLib.get({ url: `${game_data.link_base_pure}overview_villages&mode=trader&type=inc&group=${groupToBalance}&page=-1` });
    const sumResources = (sum, arr) => ['wood', 'stone', 'iron'].forEach((r) => sum[r] += arr.resources[r]);
    const sumResourcesToSend = (sum, arr) => ['wood', 'stone', 'iron'].forEach((r) => sum[r] += arr.resourcesToSend[r]);
    const calculateTotalResources = (villages) => {
        return villages.reduce((sum, arr) => {
            sumResources(sum, arr);
            return sum;
        }, new Resource(0, 0, 0));
    };

    const loadSettings = () => {
        settings = $.extend(true, settings, JSON.parse(localStorage.getItem('mintingBalancer_settings')));
        const parsedMin = parseInt(settings.minimumResourceToSend, 10);
        settings.minimumResourceToSend = Number.isFinite(parsedMin) && parsedMin >= 0 ? parsedMin : 5000;
        if (settings.mintingVillages[groupToBalance] === undefined) settings.mintingVillages[groupToBalance] = {};
        localStorage.setItem('mintingBalancer_settings', JSON.stringify(settings));
    };

    const saveSettings = () => {
        settings.mintingVillages[groupToBalance] = $('#mintingBalancer_village').val().toCoord(true);
        settings.margin = parseFloat($('#mintingBalancer_margin').val());
        settings.maximumDistanceMerchant = parseInt($('#mintingBalancer_maximumDistanceMerchant').val());
        settings.minimumResourceToSend = parseInt($('#mintingBalancer_minimumToSend').val(), 10) || 5000;
        settings.balancingMethod = $('input[name="mintingBalancer_method"]:checked').data('method');
        settings.balanceResourcesToAveragePerNextGroup = $('#mintingBalancer_balanceToAvgNextGroup').is(':checked');
        localStorage.setItem('mintingBalancer_settings', JSON.stringify(settings));

        Dialog.close();
    };

    const villagesAlreadySent = [];
    const villagesToBalance = $('#production_table').find('.row_a, .row_b').map((_, row) => {
        const v = new TribalWarsVillage(row);
        return (v && v.coordinates) ? v : null;
    }).get().filter(Boolean);
    const suggestedVillage = villagesToBalance.map((village) => {
        return {
            coordinates: village.coordinates,
            average: villagesToBalance.reduce((a, b) => a + distance(village.coordinates, b.coordinates) * b.merchants, 0) / villagesToBalance.length
        };
    }).sort((a, b) => a.average - b.average)[0]?.coordinates?.full || '';

    loadSettings();

    function changeVillage() {
        $('#mintingBalancer_village').val(suggestedVillage);
        $('#mintingBalancer_generate').prop('disabled', false);
    }

    Dialog.show('Minting Balancer',
        `<div>
            <h1>Minting Balancer Settings <span style="font-weight:bold; color: darkblue">${settings.version}</span></h1>
            Minting village:
            <input id="mintingBalancer_village" type="text" value="${settings.mintingVillages[groupToBalance]?.full ?? ''}">
            <br>
            <small>Suggested village: <a style="cursor: pointer" onclick="changeVillage()">${suggestedVillage}</a></small>
            <br><br>
            Maximum Storage (%):
            <input id="mintingBalancer_margin" type="number" value="${settings.margin}" min="0" max="1" step="0.1">
            <br><br>
            Maximum Distance Merchant:
            <input id="mintingBalancer_maximumDistanceMerchant" type="number" value="${settings.maximumDistanceMerchant}" min="0" max="20" step="1">
            <br><br>
            Minimal Resource To Send
            <input id="mintingBalancer_minimumToSend" type="number" value="${settings.minimumToSend}" min="0"><br><br>
            Balancing method:
            <input id="mintingBalancer_methodTwDefault" data-method="default" name="mintingBalancer_method" type="radio"> TW Default
            <input id="mintingBalancer_methodCoin" data-method="coin" name="mintingBalancer_method" type="radio"> Coin
            <br><br>
            Balance to average resources of next group
            <input id="mintingBalancer_balanceToAvgNextGroup" data-method="default" name="mintingBalancer_balanceToAvgNextGroup" type="checkbox">
            <br><br>
            <input type="button" class="btn" id="mintingBalancer_generate" value="Generate">
        </div>`
    );

    $(`[data-method=${settings.balancingMethod}]`).prop('checked', true);
    $('#mintingBalancer_balanceToAvgNextGroup').prop('checked', settings.balanceResourcesToAveragePerNextGroup);
    $('#mintingBalancer_generate').prop('disabled', !settings.mintingVillages[groupToBalance]?.full);
    $('#mintingBalancer_village').on('keyup', function () {
        $('#mintingBalancer_generate').prop('disabled', !$(this).val().toCoord());
    });
    $('#mintingBalancer_margin').on('keyup', function () {
        if (parseFloat($(this).val()) > 1.0) $(this).val(1.0);
    });

    $('#mintingBalancer_generate').click(() => {
        saveSettings();
        const targetMintCoord = settings.mintingVillages[groupToBalance]?.full;
        villagesToBalance.forEach((v) => v.distanceToMintVillage = parseFloat(distance(v.coordinates, settings.mintingVillages[groupToBalance]).toFixed(2)));
        const mintVillage = villagesToBalance.find((v) => v.coordinates.full === targetMintCoord) || villagesToBalance.slice().sort((a, b) => a.distanceToMintVillage - b.distanceToMintVillage)[0];
        const groupedVillages = groupBy(
            villagesToBalance.filter((v) => v.coordinates.full !== mintVillage?.coordinates?.full).sort((a, b) => a.distanceToMintVillage - b.distanceToMintVillage),
            (village) => Math.floor(village.distanceToMintVillage / settings.groupDivider) / settings.groupDivider
        ).reverse();

        $.when(getIncomingResources()).done(function (html) {
            const allIncomingResources = $(html).find('#trades_table').find('.row_a, .row_b').map((_, row) => new IncomingResourceVillage(row)).get();

            groupedVillages.forEach((villages) => {
                villages.forEach((village) => {
                    let incomingResources = allIncomingResources.filter((v) => v.id === village.id);
                    if (incomingResources.length > 0) {
                        let newResource = new Resource(0, 0, 0);
                        incomingResources.forEach((r) => {
                            ['wood', 'stone', 'iron'].forEach((resource) => {
                                newResource[resource] += r.resources[resource];
                            });
                        });
                        village.resourcesIncoming = new Resource(newResource.wood, newResource.stone, newResource.iron);
                    }
                });
            });

            let usedVillages = [];

            groupedVillages.forEach((villages, index) => {
                if (index + 1 === groupedVillages.length) {
                    if (mintVillage) {
                        villages
                            .filter((v) => v.tradingCapacity > 0)
                            .forEach((village) => village.setCoinTargetVillage(mintVillage));
                    }
                } else {
                    const villagesNextGroup = groupedVillages[index + 1];
                    const totalResourcesNextGroup = calculateTotalResources(villagesNextGroup);
                    villages
                        .filter((v) => v.tradingCapacity > 0 && (v.resources.wood > settings.minimumResourceToSend || v.resources.stone > settings.minimumResourceToSend || v.resources.iron > settings.minimumResourceToSend))
                        .sort(sortByTradingCapacity)
                        .forEach((village) => {
                            let targetVillages = villagesNextGroup
                                .filter((v) => !usedVillages.includes(v.coordinates.full) && distance(village.coordinates, v.coordinates) < settings.maximumDistanceMerchant)
                                .sort(sortByTotalResources);

                            const targetVillage = targetVillages[0];
                            if (targetVillage) {
                                usedVillages.push(targetVillage.coordinates.full);
                                village.setTargetVillage(targetVillage);
                                let shouldBalanceAllResourcesToAveragePerGroup = index !== groupedVillages.length - 2;
                                village.setAverageResourcesTargetGroup(totalResourcesNextGroup, villagesNextGroup.length, shouldBalanceAllResourcesToAveragePerGroup);
                            }
                        });
                }
            });

            const balanceResources = (targetVillage, village) => {
                ['wood', 'stone', 'iron'].forEach((resource) => {
                    const resourceToSend = village.resourcesToSend[resource];
                    const targetNewTotalResource = village.calculateTargetNewTotalResource(resource, resourceToSend);
                    const averageResourceGroup = village.averageResourcesNextGroup[resource];

                    let maximumNewTotalResourceAllowed = settings.margin * targetVillage.maxStorage;
                    if (averageResourceGroup < maximumNewTotalResourceAllowed) {
                        maximumNewTotalResourceAllowed = averageResourceGroup;
                    }

                    if (targetNewTotalResource > maximumNewTotalResourceAllowed && resourceToSend !== 0) {
                        let balancedResource = parseInt(resourceToSend - (targetNewTotalResource - maximumNewTotalResourceAllowed));
                        if (balancedResource < settings.minimumResourceToSend) balancedResource = 0;
                        village.resourcesToSend[resource] = balancedResource;
                    }
                });
            };

            groupedVillages.forEach((villages, index) => {
                villages.forEach((village) => {
                    const targetVillage = village.targetVillage;
                    if (targetVillage && index + 1 !== groupedVillages.length) {
                        balanceResources(targetVillage, village);
                        if (village.resourcesToSend.wood === 0 && village.resourcesToSend.stone === 0 && village.resourcesToSend.iron === 0) {
                            village.targetVillage = undefined;
                            village.averageResourcesNextGroup = new Resource(0, 0, 0);
                            usedVillages = usedVillages.filter((v) => v !== targetVillage.coordinates.full);
                        }
                    }
                });
            });

            groupedVillages.forEach((villages, index) => {
                const totalResources = calculateTotalResources(villages);
                villages.forEach((village) => {
                    if (!village.targetVillage && index + 1 !== groupedVillages.length) {
                        const sameGroupTarget = villages
                            .filter((v) => {
                                const dist = distance(village.coordinates, v.coordinates);
                                const lowerDistanceToMintingVillage = v.distanceToMintVillage < village.distanceToMintVillage;
                                return dist > 5 && dist < settings.maximumDistanceMerchant && lowerDistanceToMintingVillage && !usedVillages.includes(v.coordinates.full);
                            })
                            .sort(sortByTotalResources)[0];

                        if (sameGroupTarget) {
                            usedVillages.push(sameGroupTarget.coordinates.full);
                            village.setTargetVillage(sameGroupTarget);
                            village.setAverageResourcesTargetGroup(totalResources, villages.length, true);
                            village.sameGroup = true;
                            balanceResources(sameGroupTarget, village);
                        }
                    }
                });
            });

            function createHtml() {
                const linkToMintingVillage = mintVillage
                    ? `<a data-toggle="tooltip" target="_blank" href="${game_data.link_base_pure}info_village&id=${mintVillage.id}">${mintVillage?.coordinates?.full}</a>`
                    : `<span>${targetMintCoord || 'geen muntdorp'}</span>`;
                const lastRun = localStorage.getItem('mintingBalancer_lastRun');
                const total = groupedVillages.reduce((sum, villages) => {
                    villages.forEach((v) => sumResources(sum, v));
                    return sum;
                }, new Resource(0, 0, 0));
                const totalVillages = groupedVillages.reduce((sum, arr) => sum += arr.length, 0);

                const tableHtml = `<div id="mintingBalancer_content" style="border: 1px solid #7d510f; margin-bottom: 5px;">
                <table class="vis mintingBalancerTable" style="width:100%; border-spacing: 2px; border-collapse: separate; background-color: #ebd6ab;">
                    <thead>
                        <tr>
                            <th colspan="12" style="text-align:center; padding: 5px;">
                                Balance all resources towards minting village ${linkToMintingVillage}. Last run: <span style="color: darkblue">${lastRun ? formatTimes(new Date(lastRun)) : 'never'}</span>.
                            </th>
                        </tr>
                        <tr>
                            <th colspan="2" style="text-align: center">Groups</th>
                            <th colspan="2" style="padding: 5px; text-align: center">Total <span class="icon header wood"></span>${Format.number(total.wood)} (Avg. ${Format.number((total.wood / totalVillages).toFixed(0))})</th>
                            <th colspan="4" style="text-align: center">Total <span class="icon header stone"></span>${Format.number(total.stone)} (Avg. ${Format.number((total.stone / totalVillages).toFixed(0))})</th>
                            <th colspan="4" style="text-align: center">Total <span class="icon header iron"></span>${Format.number(total.iron)} (Avg. ${Format.number((total.iron / totalVillages).toFixed(0))})</th>
                        </tr>
                        ${groupedVillages.map((villages, index) => {
                            const totalResourceTobeSend = villages.reduce((sum, v) => {
                                if (v.targetVillage && enoughResources(v.resourcesToSend)) sumResourcesToSend(sum, v);
                                return sum;
                            }, new Resource(0, 0, 0));
                            const isLastGroup = (index + 1) === groupedVillages.length;
                            return `<tr class="mintingBalancerHeadRow-${index}">
                                <td colspan="2" style="text-align: center">
                                    <b>[<span style="color: darkblue">${villages.filter((village) => village.targetVillage && enoughResources(village.resourcesToSend)).length}/${villages.length}</span></b> Villages<b>]</b> Group <b style="cursor: pointer" data-group="${index}" class="mintingBalancer_group">${index}</b> -> <b>${isLastGroup ? `${linkToMintingVillage}` : index + 1}</b>
                                </td>
                                <td colspan="2" style="text-align: center"><span class="mintingBalancer-group-${index}-wood-sent">0</span> / <span class="icon header wood"></span>${Format.number(totalResourceTobeSend.wood)}</td>
                                <td colspan="4" style="text-align: center"><span class="mintingBalancer-group-${index}-stone-sent">0</span> / <span class="icon header stone"></span>${Format.number(totalResourceTobeSend.stone)}</td>
                                <td colspan="4" style="text-align: center"><span class="mintingBalancer-group-${index}-iron-sent">0</span> / <span class="icon header iron"></span>${Format.number(totalResourceTobeSend.iron)}</td>
                            </tr>`;
                        }).join('')}
                    </thead>
                    <tbody></tbody>
                </table>
                </div>`;
                $('#contentContainer').before(tableHtml);

                $('.mintingBalancer_group').click(function () {
                    $('#production_table .quickedit-label').closest('tr').hide();

                    const groupIndex = $(this).data('group');
                    const productionTh = $('#production_table tr:first th:eq(1)');

                    groupedVillages[groupIndex].forEach((v) => {
                        $(`#production_table .quickedit-label:contains("${v.coordinates.full}")`).closest('tr').show();
                        productionTh.html(productionTh.html().replace(/\d+/g, groupedVillages[groupIndex].length));
                        document.getElementById("production_table").scrollIntoView({ behavior: "smooth" });
                    });
                });

                createRows(mintVillage, linkToMintingVillage);
            }

            function createRows(mintingVillage, linkToMintingVillage) {
                groupedVillages.forEach((villages, index) => {
                    const total = calculateTotalResources(villages);
                    const isLastGroup = (index + 1) === groupedVillages.length;

                    let rowHeader = `
                    <tr>
                        <th colspan="12" style="text-align: center" data-group="${index}"><b>[<span style="color: darkblue">${villages.filter((village) => village.targetVillage && enoughResources(village.resourcesToSend)).length}/${villages.length}</span></b> Villages<b>]</b> Group <b>${index}</b> -> ${isLastGroup ? `${linkToMintingVillage}` : index + 1}</th>
                    </tr>
                    <tr>
                        <th colspan="2"></th>
                        <th colspan="2" style="text-align:center">Total <span class="icon header wood"></span>${Format.number(total.wood)} (Avg. ${Format.number((total.wood / villages.length).toFixed(0))})</th>
                        <th colspan="4" style="text-align:center">Total <span class="icon header stone"></span>${Format.number(total.stone)} (Avg. ${Format.number((total.stone / villages.length).toFixed(0))})</th>
                        <th colspan="4" style="text-align:center">Total <span class="icon header iron"></span>${Format.number(total.iron)} (Avg. ${Format.number((total.iron / villages.length).toFixed(0))})</th>
                    </tr>
                    <tr>
                        <th colspan="2" style="text-align:center">Source</th>
                        <th colspan="2" style="text-align:center">Target</th>
                        <th colspan="1" style="text-align:center">Distance</th>
                        <th colspan="1" style="text-align:center">Wood</th>
                        <th colspan="1" style="text-align:center">Stone</th>
                        <th colspan="1" style="text-align:center">Iron</th>
                        <th colspan="5"></th>
                    </tr>`;
                    $('#mintingBalancer_content tbody').append(rowHeader);

                    villages
                        .filter((village) => village.targetVillage && enoughResources(village.resourcesToSend))
                        .sort((v1, v2) => distance(v1.coordinates, v1.targetVillage.coordinates) - distance(v2.coordinates, v2.targetVillage.coordinates))
                        .forEach((village, villageIndex) => {
                            const btnClass = `mintingBalancer_sendBtn-${index}-${villageIndex}`;
                            let row = `<tr class="row_a mintingBalancer_resourceRow" height="30">
                                <td colspan="2" style="text-align:center">
                                    <a target="_blank" href="/game.php?village=${game_data.village.id}&screen=info_village&id=${village.id}">
                                        ${village.name}
                                    </a>
                                </td>
                                <td colspan="2" style="text-align:center; background-color: ${village.sameGroup ? 'lightgreen' : ''}">
                                    ${isLastGroup
                                    ? linkToMintingVillage
                                    : `<a target="_blank" href="/game.php?village=${game_data.village.id}&screen=info_village&id=${village.targetVillage.id}" data-toggle="tooltip">${village.targetVillage.name}</a>`}
                                </td>
                                <td colspan="1" style="text-align:center">${distance(village.coordinates, village.targetVillage.coordinates).toFixed(2)}</td>
                                <td colspan="1" style="text-align:center"><span class="icon header wood"></span>${Format.number(village.resourcesToSend.wood)}</td>
                                <td colspan="1" style="text-align:center"><span class="icon header stone"></span>${Format.number(village.resourcesToSend.stone)}</td>
                                <td colspan="1" style="text-align:center"><span class="icon header iron"></span>${Format.number(village.resourcesToSend.iron)}</td>
                                <td colspan="5" style="text-align:center"><input type="button" class="btn ${btnClass}" value="Send Resource"></td>
                            </tr>`;
                            $('#mintingBalancer_content tbody').append(row);

                            $(`.${btnClass}`).click(function () {
                                const $btn = $(this);
                                const $row = $btn.closest('tr');
                                $btn.prop('disabled', true);
                                sendResources(village, index, $row);
                            });
                        });
                });
            }

            function sendResources(village, group, $row) {
                if (!villagesAlreadySent.includes(village.id)) {
                    villagesAlreadySent.push(village.id);
                    localStorage.setItem('mintingBalancer_lastRun', new Date().toISOString());

                    twLib.post({
                        url: `/game.php?village=${village.id}&screen=market&ajaxaction=map_send`,
                        data: {
                            target_id: village.targetVillage.id,
                            wood: village.resourcesToSend.wood,
                            stone: village.resourcesToSend.stone,
                            iron: village.resourcesToSend.iron,
                            h: game_data.csrf
                        },
                        dataType: "json",
                        headers: { 'TribalWars-Ajax': 1 },
                        success: (result) => {
                            if ($row) $row.remove();
                            if (result.response) {
                                $(`.mintingBalancer-group-${group}-wood-sent`).html(Format.number(parseInt($(`.mintingBalancer-group-${group}-wood-sent`).text().replace(/\D/g, '') || 0) + village.resourcesToSend.wood));
                                $(`.mintingBalancer-group-${group}-stone-sent`).html(Format.number(parseInt($(`.mintingBalancer-group-${group}-stone-sent`).text().replace(/\D/g, '') || 0) + village.resourcesToSend.stone));
                                $(`.mintingBalancer-group-${group}-iron-sent`).html(Format.number(parseInt($(`.mintingBalancer-group-${group}-iron-sent`).text().replace(/\D/g, '') || 0) + village.resourcesToSend.iron));
                                UI.SuccessMessage(result.response.message);
                            }
                            if (result.error) {
                                console.log('error for', village);
                                UI.ErrorMessage(result.error.join(','));
                            }
                            $('.mintingBalancer_resourceRow:first input').focus();
                        }
                    });
                }
            }

            $('#mintingBalancer_content').remove();
            createHtml();
            $('.mintingBalancer_resourceRow:first input').focus();
        });
    });
}
